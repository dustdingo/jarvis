-- Default pickup time per kid, foods each kid likes or doesn't (for lunch decisions),
-- and "get ready" rules: flag a matching calendar event some days ahead with a prep note.
alter table public.jarvis_kid_info add column if not exists pickup text;   -- "HH:MM"

create table if not exists public.jarvis_food (
  id uuid primary key default gen_random_uuid(),
  kid_id text not null,
  food text not null,
  likes boolean not null,
  created_at timestamptz not null default now(),
  unique (kid_id, food)
);
alter table public.jarvis_food enable row level security;

create table if not exists public.jarvis_prep (
  id uuid primary key default gen_random_uuid(),
  person text not null,           -- adam | hannah
  match text not null,            -- words in the event title, any case
  days_before int not null default 3 check (days_before between 1 and 14),
  note text not null,             -- what to do to get ready
  created_at timestamptz not null default now()
);
alter table public.jarvis_prep enable row level security;

create or replace function public.jarvis_food_set(p_code text, p_kid text, p_food text, p_likes boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_food(kid_id, food, likes) values (p_kid, lower(btrim(p_food)), p_likes)
  on conflict (kid_id, food) do update set likes = excluded.likes;
end $$;

create or replace function public.jarvis_food_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_food where id = p_id;
end $$;

create or replace function public.jarvis_prep_add(p_code text, p_person text, p_match text, p_days int, p_note text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_prep(person, match, days_before, note) values (lower(p_person), btrim(p_match), coalesce(p_days,3), btrim(p_note))
  returning id into nid;
  return nid;
end $$;

create or replace function public.jarvis_prep_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_prep where id = p_id;
end $$;

grant execute on function public.jarvis_food_set(text,text,text,boolean), public.jarvis_food_remove(text,uuid),
  public.jarvis_prep_add(text,text,text,int,text), public.jarvis_prep_remove(text,uuid) to anon, authenticated;

create or replace function public.jarvis_get(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_notes where day < (now() at time zone 'America/New_York')::date - 7;
  return json_build_object(
    'kids', (select coalesce(json_agg(json_build_object('id',k.id,'name',k.name,'school',i.school,'pickup',i.pickup,'hair_up_days',coalesce(i.hair_up_days,'{}')) order by k.ord),'[]')
             from public.kids k left join public.jarvis_kid_info i on i.kid_id = k.id),
    'lunch', (select coalesce(json_agg(l),'[]') from public.jarvis_lunch l where l.day between p_from and p_to),
    'menu', (select coalesce(json_agg(m),'[]') from public.jarvis_menu m where m.day between p_from and p_to),
    'items', (select coalesce(json_agg(json_build_object('id',x.id,'list',x.list,'title',x.title,'done',x.done,'created_at',x.created_at,'done_at',x.done_at) order by x.done, x.created_at),'[]')
              from public.jarvis_items x where not x.deleted and (not x.done or x.done_at > now() - interval '1 day')),
    'notes', (select coalesce(json_agg(n order by n.at nulls first, n.created_at),'[]') from public.jarvis_notes n),
    'countdowns', (select coalesce(json_agg(c order by c.day),'[]') from public.jarvis_countdowns c
                   where c.day >= (now() at time zone 'America/New_York')::date),
    'school', (select coalesce(json_agg(s order by s.day),'[]') from public.jarvis_school_calendar s where s.day between p_from and p_to),
    'food', (select coalesce(json_agg(f order by f.likes desc, f.food),'[]') from public.jarvis_food f),
    'prep', (select coalesce(json_agg(p order by p.created_at),'[]') from public.jarvis_prep p),
    'verse', (select value from public.jarvis_cache where key = 'verse'),
    'server_time', now());
end $$;
