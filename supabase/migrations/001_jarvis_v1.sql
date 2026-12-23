-- Jarvis V1: family command center tables, in the Chore Royale Supabase project.
-- Every read and write goes through security-definer functions that check the family code
-- (the same code Chore Royale uses, via public._code_ok). No table is readable directly.

create table if not exists public.jarvis_kid_info (
  kid_id text primary key references public.kids(id) on delete cascade,
  school text,
  hair_up_days int[] not null default '{}'   -- ISO weekdays, 1 = Monday ... 5 = Friday
);
create table if not exists public.jarvis_lunch (
  day date not null,
  kid_id text not null references public.kids(id) on delete cascade,
  choice text not null check (choice in ('buy','pack')),
  set_at timestamptz not null default now(),
  primary key (day, kid_id)
);
create table if not exists public.jarvis_menu (
  day date not null,
  school text not null,
  items text not null,
  primary key (day, school)
);
create table if not exists public.jarvis_items (
  id uuid primary key default gen_random_uuid(),
  list text not null check (list in ('todo','shopping')),
  title text not null check (length(title) between 1 and 200),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create table if not exists public.jarvis_countdowns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 80),
  day date not null
);
-- Private settings such as calendar feed URLs. Only the edge function (service role) reads it.
create table if not exists public.jarvis_config (key text primary key, value text not null);
create table if not exists public.jarvis_cache (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

alter table public.jarvis_kid_info   enable row level security;
alter table public.jarvis_lunch      enable row level security;
alter table public.jarvis_menu       enable row level security;
alter table public.jarvis_items      enable row level security;
alter table public.jarvis_countdowns enable row level security;
alter table public.jarvis_config     enable row level security;
alter table public.jarvis_cache      enable row level security;

insert into public.jarvis_kid_info(kid_id) select id from public.kids on conflict do nothing;

create or replace function public.jarvis_get(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return json_build_object(
    'kids', (select coalesce(json_agg(json_build_object('id',k.id,'name',k.name,'school',i.school,'hair_up_days',coalesce(i.hair_up_days,'{}')) order by k.ord),'[]')
             from public.kids k left join public.jarvis_kid_info i on i.kid_id = k.id),
    'lunch', (select coalesce(json_agg(l),'[]') from public.jarvis_lunch l where l.day between p_from and p_to),
    'menu', (select coalesce(json_agg(m),'[]') from public.jarvis_menu m where m.day between p_from and p_to),
    'items', (select coalesce(json_agg(x order by x.done, x.created_at),'[]') from public.jarvis_items x
              where not x.done or x.done_at > now() - interval '1 day'),
    'countdowns', (select coalesce(json_agg(c order by c.day),'[]') from public.jarvis_countdowns c
                   where c.day >= (now() at time zone 'America/New_York')::date),
    'server_time', now());
end $$;

-- Packing is the default, so 'pack' simply clears a 'buy' mark.
create or replace function public.jarvis_set_lunch(p_code text, p_day date, p_kid text, p_choice text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  if p_choice = 'pack' then
    delete from public.jarvis_lunch where day = p_day and kid_id = p_kid;
    return 'pack';
  end if;
  if p_choice <> 'buy' then raise exception 'bad choice'; end if;
  insert into public.jarvis_lunch(day, kid_id, choice) values (p_day, p_kid, 'buy')
  on conflict (day, kid_id) do update set choice = 'buy', set_at = now();
  return 'buy';
end $$;

create or replace function public.jarvis_item_add(p_code text, p_list text, p_title text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_items(list, title) values (p_list, btrim(p_title)) returning id into nid;
  return nid;
end $$;

create or replace function public.jarvis_item_set(p_code text, p_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  update public.jarvis_items set done = p_done, done_at = case when p_done then now() end where id = p_id;
end $$;

create or replace function public.jarvis_item_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_items where id = p_id;
end $$;

create or replace function public.jarvis_countdown_add(p_code text, p_title text, p_day date)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_countdowns(title, day) values (btrim(p_title), p_day) returning id into nid;
  return nid;
end $$;

create or replace function public.jarvis_countdown_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_countdowns where id = p_id;
end $$;

revoke all on function
  public.jarvis_get(text,date,date), public.jarvis_set_lunch(text,date,text,text),
  public.jarvis_item_add(text,text,text), public.jarvis_item_set(text,uuid,boolean), public.jarvis_item_remove(text,uuid),
  public.jarvis_countdown_add(text,text,date), public.jarvis_countdown_remove(text,uuid)
from public;
grant execute on function
  public.jarvis_get(text,date,date), public.jarvis_set_lunch(text,date,text,text),
  public.jarvis_item_add(text,text,text), public.jarvis_item_set(text,uuid,boolean), public.jarvis_item_remove(text,uuid),
  public.jarvis_countdown_add(text,text,date), public.jarvis_countdown_remove(text,uuid)
to anon, authenticated;
