-- Dinners are notes of kind 'dinner': one for a date, or one that repeats on a weekday (pizza every Friday).
-- A date beats the weekly one. Adding a dinner replaces the one already in that spot.
alter table public.jarvis_notes drop constraint if exists jarvis_notes_kind_check;
alter table public.jarvis_notes add constraint jarvis_notes_kind_check check (kind in ('forget','after','special','event','dinner'));

create or replace function public._jarvis_one_dinner() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  delete from public.jarvis_notes where kind = 'dinner'
    and ((new.day is not null and day = new.day) or (new.day is null and day is null and weekdays && new.weekdays));
  return new;
end $$;
revoke all on function public._jarvis_one_dinner() from public, anon, authenticated;
drop trigger if exists jarvis_one_dinner on public.jarvis_notes;
create trigger jarvis_one_dinner before insert on public.jarvis_notes for each row when (new.kind = 'dinner') execute function public._jarvis_one_dinner();
