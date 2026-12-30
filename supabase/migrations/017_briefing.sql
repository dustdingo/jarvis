-- Daily briefing at /adambriefing/: Adam's private page. It has its own code, separate from the family code.
-- The page's words and data live only in these tables, never in this public repo.
--   brief_doc    documents the page reads: things (from the Mac), morning, projects, rules, health, time
--   brief_state  what was changed on the page: schedule moves, project columns, Muse items, prayers
--   brief_cmds   changes waiting for the Mac to make in Things (check off, reopen, add, set a deadline). It never deletes.
create table if not exists public.brief_doc (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.brief_state (key text primary key check (key in ('adj','pst','mus','prayed','dec')), value jsonb not null default '{}', updated_at timestamptz not null default now());
create table if not exists public.brief_cmds (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('complete','reopen','add','date')),
  payload jsonb not null check (length(payload::text) < 2000),
  status text not null default 'queued' check (status in ('queued','done','failed')),
  error text,
  created_at timestamptz not null default clock_timestamp(),
  done_at timestamptz
);
create index if not exists brief_cmds_open on public.brief_cmds(created_at) where status = 'queued';
create table if not exists public.brief_tries (at timestamptz not null default now());
alter table public.brief_doc   enable row level security;
alter table public.brief_state enable row level security;
alter table public.brief_cmds  enable row level security;
alter table public.brief_tries enable row level security;

-- Wrong codes are counted. After 20 in 15 minutes every try is refused until they age out.
-- Returns false instead of raising, so the count is kept.
create or replace function public._brief_ok(p text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  if (select count(*) from brief_tries where at > now() - interval '15 minutes') >= 20 then return false; end if;
  select value into h from jarvis_config where key = 'brief_code_hash';
  if h is not null and p is not null and h = extensions.crypt(trim(p), h) then return true; end if;
  if p is not null then
    delete from brief_tries where at < now() - interval '1 day';
    insert into brief_tries default values;
    perform pg_sleep(0.4);
  end if;
  return false;
end $$;
revoke all on function public._brief_ok(text) from public, anon, authenticated;

-- First use only: the family code proves it's the family, then the new code is the only way in.
create or replace function public.brief_setup(p_family text, p_new text)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (select 1 from jarvis_config where key = 'brief_code_hash') then return json_build_object('error', 'already_set'); end if;
  if not public._code_ok(p_family) then return json_build_object('error', 'family'); end if;
  if length(trim(coalesce(p_new, ''))) < 6 then return json_build_object('error', 'short'); end if;
  if public._code_ok(p_new) then return json_build_object('error', 'same'); end if;
  insert into jarvis_config(key, value) values ('brief_code_hash', extensions.crypt(trim(p_new), extensions.gen_salt('bf', 8)));
  return json_build_object('ok', true);
end $$;

create or replace function public.brief_get(p_code text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from jarvis_config where key = 'brief_code_hash') then return json_build_object('error', 'setup'); end if;
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  return json_build_object(
    'docs', (select coalesce(json_object_agg(key, json_build_object('at', updated_at, 'v', value)), '{}') from brief_doc),
    'state', (select coalesce(json_object_agg(key, value), '{}') from brief_state),
    'cmds', (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'p', payload, 'status', status, 'at', created_at, 'done_at', done_at) order by created_at), '[]')
             from brief_cmds where created_at > now() - interval '3 days' or status = 'queued'),
    'cal', (select json_build_object('at', value->>'fetchedAt', 'status', value->'adam'->>'status', 'events', value->'adam'->'events')
            from jarvis_cache where key = 'calendars'),
    'now', now());
end $$;

-- One field at a time, so two devices don't undo each other. A null value removes the field.
create or replace function public.brief_set(p_code text, p_key text, p_field text, p_value jsonb)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  if length(coalesce(p_field, '')) not between 1 and 300 or length(coalesce(p_value::text, '')) > 2000 then return json_build_object('error', 'bad'); end if;
  insert into brief_state(key, value) values (p_key, jsonb_strip_nulls(jsonb_build_object(p_field, p_value)))
  on conflict (key) do update set updated_at = now(),
    value = case when p_value is null or p_value = 'null'::jsonb then brief_state.value - p_field
                 else brief_state.value || jsonb_build_object(p_field, p_value) end;
  return json_build_object('ok', true);
end $$;

create or replace function public.brief_cmd(p_code text, p_kind text, p_payload jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  insert into brief_cmds(kind, payload) values (p_kind, p_payload) returning id into nid;
  return json_build_object('id', nid);
end $$;

-- Undo: takes back a change the Mac hasn't made yet. 'late' means the Mac already made it.
create or replace function public.brief_uncmd(p_code text, p_id uuid)
returns json language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  delete from brief_cmds where id = p_id and status = 'queued';
  get diagnostics n = row_count;
  return case when n = 1 then json_build_object('ok', true) else json_build_object('late', true) end;
end $$;

-- The Mac's side. p_token's SHA-256 is in jarvis_config brief_mac_sha256. p_docs: {things|morning|health|time: {...}}
-- p_results: [{id, ok, error}]. Results are saved before the queue is read, so nothing runs twice.
create or replace function public.brief_mac(p_token text, p_docs jsonb, p_results jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select value into t from jarvis_config where key = 'brief_mac_sha256';
  if coalesce(t, '') = '' or encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') is distinct from t then
    perform pg_sleep(0.4);
    raise exception 'locked';
  end if;
  update brief_cmds c set status = case when (r->>'ok')::boolean then 'done' else 'failed' end, error = left(r->>'error', 300), done_at = clock_timestamp()
    from jsonb_array_elements(coalesce(p_results, '[]')) r where c.id = (r->>'id')::uuid and c.status = 'queued';
  insert into brief_doc(key, value, updated_at)
    select e.key, e.value, clock_timestamp() from jsonb_each(coalesce(p_docs, '{}')) e
     where e.key in ('things','morning','health','time') and jsonb_typeof(e.value) = 'object'
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  delete from brief_cmds where status <> 'queued' and created_at < now() - interval '30 days';
  return (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'p', payload) order by created_at), '[]') from brief_cmds where status = 'queued');
end $$;

revoke all on function public.brief_setup(text,text), public.brief_get(text), public.brief_set(text,text,text,jsonb),
  public.brief_cmd(text,text,jsonb), public.brief_uncmd(text,uuid), public.brief_mac(text,jsonb,jsonb) from public;
grant execute on function public.brief_setup(text,text), public.brief_get(text), public.brief_set(text,text,text,jsonb),
  public.brief_cmd(text,text,jsonb), public.brief_uncmd(text,uuid), public.brief_mac(text,jsonb,jsonb) to anon, authenticated;
