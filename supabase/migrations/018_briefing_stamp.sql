-- The page checks every minute. When nothing changed since its last copy, it gets a short answer instead of all of it.
create or replace function public._brief_stamp() returns text language sql stable security definer set search_path = public as $$
  select md5(concat_ws('|', (select string_agg(key || updated_at, ',' order by key) from brief_doc), (select string_agg(key || updated_at, ',' order by key) from brief_state),
    (select string_agg(id::text || status, ',' order by created_at) from brief_cmds where created_at > now() - interval '3 days' or status = 'queued'),
    (select md5(value->'adam'->>'events') from jarvis_cache where key = 'calendars')));
$$;
revoke all on function public._brief_stamp() from public, anon, authenticated;

drop function if exists public.brief_get(text);
create or replace function public.brief_get(p_code text, p_stamp text default null)
returns json language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if not exists (select 1 from jarvis_config where key = 'brief_code_hash') then return json_build_object('error', 'setup'); end if;
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  s := public._brief_stamp();
  if p_stamp = s then return json_build_object('same', true, 'now', now()); end if;
  return json_build_object(
    'stamp', s,
    'docs', (select coalesce(json_object_agg(key, json_build_object('at', updated_at, 'v', value)), '{}') from brief_doc),
    'state', (select coalesce(json_object_agg(key, value), '{}') from brief_state),
    'cmds', (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'p', payload, 'status', status, 'at', created_at, 'done_at', done_at) order by created_at), '[]')
             from brief_cmds where created_at > now() - interval '3 days' or status = 'queued'),
    'cal', (select json_build_object('at', value->>'fetchedAt', 'status', value->'adam'->>'status', 'events', value->'adam'->'events')
            from jarvis_cache where key = 'calendars'),
    'now', now());
end $$;
revoke all on function public.brief_get(text, text) from public;
grant execute on function public.brief_get(text, text) to anon, authenticated;

-- A change counts as made at the time the Mac made it, so the Things copy read just after it is the newer one.
create or replace function public.brief_mac(p_token text, p_docs jsonb, p_results jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select value into t from jarvis_config where key = 'brief_mac_sha256';
  if coalesce(t, '') = '' or encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') is distinct from t then
    perform pg_sleep(0.4);
    raise exception 'locked';
  end if;
  update brief_cmds c set status = case when (r->>'ok')::boolean then 'done' else 'failed' end, error = left(r->>'error', 300), done_at = coalesce((r->>'at')::timestamptz, clock_timestamp())
    from jsonb_array_elements(coalesce(p_results, '[]')) r where c.id = (r->>'id')::uuid and c.status = 'queued';
  insert into brief_doc(key, value, updated_at)
    select e.key, e.value, clock_timestamp() from jsonb_each(coalesce(p_docs, '{}')) e
     where e.key in ('things','morning','health','time') and jsonb_typeof(e.value) = 'object'
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  delete from brief_cmds where status <> 'queued' and created_at < now() - interval '30 days';
  return (select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'p', payload) order by created_at), '[]') from brief_cmds where status = 'queued');
end $$;
