-- Declutter: where each section really is in its room, set by dragging on the floor plan.
-- Stored beside the plan as spots.<room>.<section> = [x, y, width, height] in feet. Null puts a room back to even pieces.
create or replace function public.declutter_spots_set(p_code text, p_room text, p_spots jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  if not exists (select 1 from public.declutter_rooms where id = p_room) then raise exception 'no such room'; end if;
  if p_spots is not null and (jsonb_typeof(p_spots) <> 'object' or length(p_spots::text) > 10000) then raise exception 'bad spots'; end if;
  update public.declutter_plan
     set data = case when p_spots is null then data #- array['spots', p_room]
                else jsonb_set(data, '{spots}', coalesce(data->'spots','{}') || jsonb_build_object(p_room, p_spots)) end
   where id = 1;
end $$;
revoke all on function public.declutter_spots_set(text,text,jsonb) from public;
grant execute on function public.declutter_spots_set(text,text,jsonb) to anon, authenticated;
