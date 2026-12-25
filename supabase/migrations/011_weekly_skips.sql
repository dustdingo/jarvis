-- Weekly notes can be skipped on single dates ("no violin this Tuesday") without losing the weekly entry.
alter table public.jarvis_notes add column if not exists skip_days date[] not null default '{}';
