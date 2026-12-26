-- Declutter 2027: a shared checklist at /declutter/, behind the same family code.
-- The rooms, tasks and tips are loaded straight into the database, never into this public repo.

create table if not exists public.declutter_rooms (
  id text primary key,
  ord int not null,
  name text not null,
  intro text not null default '',
  tips jsonb not null default '[]',
  done_when text not null default ''
);
create table if not exists public.declutter_tasks (
  id uuid primary key default gen_random_uuid(),
  room text not null references public.declutter_rooms(id),
  grp text not null default '',
  title text not null check (length(title) between 1 and 120),
  owner text not null default 'Shared' check (owner in ('Adam','Hannah','Shared')),
  day date not null,
  ord int not null default 1000,
  note text not null default '' check (length(note) <= 1000),
  done_at timestamptz,
  done_by text check (done_by in ('Adam','Hannah')),
  removed boolean not null default false,
  things_id text unique,          -- the matching to-do in Things, for Claude to update
  updated_at timestamptz not null default now()
);
-- Only things worth selling are tracked. Whatever is donated or tossed just leaves.
create table if not exists public.declutter_sell (
  id uuid primary key default gen_random_uuid(),
  item text not null check (length(item) between 1 and 120),
  added_by text check (added_by in ('Adam','Hannah')),
  sold_at timestamptz,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
-- The floor plan behind the progress map: one row, loaded privately.
create table if not exists public.declutter_plan (
  id int primary key default 1 check (id = 1),
  data jsonb not null
);
create index if not exists declutter_tasks_room on public.declutter_tasks(room);

alter table public.declutter_rooms enable row level security;
alter table public.declutter_tasks enable row level security;
alter table public.declutter_sell  enable row level security;
alter table public.declutter_plan  enable row level security;

create or replace function public.declutter_get(p_code text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return json_build_object(
    'rooms', (select coalesce(json_agg(r order by r.ord),'[]') from public.declutter_rooms r),
    'tasks', (select coalesce(json_agg(json_build_object('id',t.id,'room',t.room,'grp',t.grp,'title',t.title,'owner',t.owner,
                'day',t.day,'note',t.note,'done_at',t.done_at,'done_by',t.done_by) order by t.ord, t.day, t.title),'[]')
              from public.declutter_tasks t where not t.removed),
    'sell', (select coalesce(json_agg(json_build_object('id',x.id,'item',x.item,'sold_at',x.sold_at) order by x.created_at),'[]')
             from public.declutter_sell x where not x.removed));
end $$;

create or replace function public.declutter_floor(p_code text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return (select data from public.declutter_plan where id = 1);
end $$;

create or replace function public.declutter_done(p_code text, p_id uuid, p_done boolean, p_who text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  update public.declutter_tasks
     set done_at = case when p_done then coalesce(done_at, now()) end,
         done_by = case when p_done then coalesce(done_by, p_who) end,
         updated_at = now()
   where id = p_id;
end $$;

-- Changes only the fields that are sent, so two people editing one task don't undo each other.
create or replace function public.declutter_task_set(p_code text, p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  update public.declutter_tasks
     set title   = coalesce(btrim(p_patch->>'title'), title),
         owner   = coalesce(p_patch->>'owner', owner),
         day     = coalesce((p_patch->>'day')::date, day),
         note    = coalesce(btrim(p_patch->>'note'), note),
         removed = coalesce((p_patch->>'removed')::boolean, removed),
         updated_at = now()
   where id = p_id;
end $$;

create or replace function public.declutter_task_add(p_code text, p_room text, p_title text, p_owner text, p_day date)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.declutter_tasks(room, grp, title, owner, day)
  values (p_room, 'Added later', btrim(p_title), p_owner, p_day) returning id into nid;
  return nid;
end $$;

create or replace function public.declutter_sell_add(p_code text, p_item text, p_who text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.declutter_sell(item, added_by) values (btrim(p_item), p_who) returning id into nid;
  return nid;
end $$;

create or replace function public.declutter_sell_set(p_code text, p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  update public.declutter_sell
     set sold_at = case when p_patch ? 'sold' then case when (p_patch->>'sold')::boolean then now() end else sold_at end,
         removed = coalesce((p_patch->>'removed')::boolean, removed)
   where id = p_id;
end $$;

-- For Jarvis: which rooms have open tasks on each coming day. Names only.
create or replace function public.declutter_ahead(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return (select coalesce(json_object_agg(d.day, d.rooms),'{}') from (
    select x.day, json_agg(x.name order by x.ord) as rooms from (
      select distinct t.day, r.name, r.ord from public.declutter_tasks t join public.declutter_rooms r on r.id = t.room
      where not t.removed and t.done_at is null and t.day between p_from and p_to) x
    group by x.day) d);
end $$;

revoke all on table public.declutter_rooms, public.declutter_tasks, public.declutter_sell, public.declutter_plan from anon, authenticated;
revoke all on function
  public.declutter_get(text), public.declutter_done(text,uuid,boolean,text), public.declutter_task_set(text,uuid,jsonb),
  public.declutter_task_add(text,text,text,text,date), public.declutter_sell_add(text,text,text),
  public.declutter_sell_set(text,uuid,jsonb), public.declutter_ahead(text,date,date),
  public.declutter_floor(text)
from public;
grant execute on function
  public.declutter_get(text), public.declutter_done(text,uuid,boolean,text), public.declutter_task_set(text,uuid,jsonb),
  public.declutter_task_add(text,text,text,text,date), public.declutter_sell_add(text,text,text),
  public.declutter_sell_set(text,uuid,jsonb), public.declutter_ahead(text,date,date),
  public.declutter_floor(text)
to anon, authenticated;
