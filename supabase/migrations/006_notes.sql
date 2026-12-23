-- "Don't forget" items and after-school plans, per kid or for everyone.
-- Either a single date (day) or repeating ISO weekdays (1 Mon .. 7 Sun).
create table if not exists public.jarvis_notes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('forget','after')),
  kid_id text,                 -- null = everyone / family (e.g. "Pickup: Hannah")
  title text not null,
  day date,
  weekdays int[],
  at text,                     -- optional "HH:MM"
  created_at timestamptz not null default now(),
  check (day is not null or coalesce(array_length(weekdays,1),0) > 0)
);
alter table public.jarvis_notes enable row level security;

create or replace function public.jarvis_note_add(p_code text, p_kind text, p_kid text, p_title text, p_day date, p_weekdays int[], p_at text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_notes(kind, kid_id, title, day, weekdays, at)
  values (p_kind, nullif(p_kid,''), btrim(p_title), p_day, case when p_day is null then p_weekdays end, nullif(p_at,''))
  returning id into nid;
  return nid;
end $$;

create or replace function public.jarvis_note_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_notes where id = p_id;
end $$;

grant execute on function public.jarvis_note_add(text,text,text,text,date,int[],text), public.jarvis_note_remove(text,uuid) to anon, authenticated;

create or replace function public.jarvis_get(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_notes where day < (now() at time zone 'America/New_York')::date - 7;
  return json_build_object(
    'kids', (select coalesce(json_agg(json_build_object('id',k.id,'name',k.name,'school',i.school,'hair_up_days',coalesce(i.hair_up_days,'{}')) order by k.ord),'[]')
             from public.kids k left join public.jarvis_kid_info i on i.kid_id = k.id),
    'lunch', (select coalesce(json_agg(l),'[]') from public.jarvis_lunch l where l.day between p_from and p_to),
    'menu', (select coalesce(json_agg(m),'[]') from public.jarvis_menu m where m.day between p_from and p_to),
    'items', (select coalesce(json_agg(json_build_object('id',x.id,'list',x.list,'title',x.title,'done',x.done,'created_at',x.created_at,'done_at',x.done_at) order by x.done, x.created_at),'[]')
              from public.jarvis_items x where not x.deleted and (not x.done or x.done_at > now() - interval '1 day')),
    'notes', (select coalesce(json_agg(n order by n.at nulls first, n.created_at),'[]') from public.jarvis_notes n),
    'countdowns', (select coalesce(json_agg(c order by c.day),'[]') from public.jarvis_countdowns c
                   where c.day >= (now() at time zone 'America/New_York')::date),
    'school', (select coalesce(json_agg(s order by s.day),'[]') from public.jarvis_school_calendar s where s.day between p_from and p_to),
    'verse', (select value from public.jarvis_cache where key = 'verse'),
    'server_time', now());
end $$;
