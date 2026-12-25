-- Pickup time on half days, per kid. Times are set in the live database, for example:
--   update public.jarvis_kid_info set half_pickup = '11:30' where kid_id = 'k1';
alter table public.jarvis_kid_info add column if not exists half_pickup text;

create or replace function public.jarvis_get(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_notes where day < (now() at time zone 'America/New_York')::date - 7;
  return json_build_object(
    'kids', (select coalesce(json_agg(json_build_object('id',k.id,'name',k.name,'school',i.school,'pickup',i.pickup,'half_pickup',i.half_pickup,'hair_up_days',coalesce(i.hair_up_days,'{}')) order by k.ord),'[]')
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
