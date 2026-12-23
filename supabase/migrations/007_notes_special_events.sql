-- Connector-added items: special days and events, with where they came from.
alter table public.jarvis_notes drop constraint if exists jarvis_notes_kind_check;
alter table public.jarvis_notes add constraint jarvis_notes_kind_check check (kind in ('forget','after','special','event'));
alter table public.jarvis_notes add column if not exists source text;
alter table public.jarvis_notes add column if not exists end_day date;
-- The connector's secret URL token and its family-specific instructions also live in jarvis_config
-- (mcp_token, mcp_instructions); they are set in the database only, never in this repo.
