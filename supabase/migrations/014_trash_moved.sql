-- A 'trash' note moves one week's trash pickup to its date (holiday weeks).
alter table public.jarvis_notes drop constraint if exists jarvis_notes_kind_check;
alter table public.jarvis_notes add constraint jarvis_notes_kind_check check (kind in ('forget','after','special','event','dinner','trash'));
