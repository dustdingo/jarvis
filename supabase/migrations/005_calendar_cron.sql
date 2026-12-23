-- Refresh the calendar cache every 10 minutes from the database itself, so it stays current
-- with no screen open (the daily briefing reads it at 4:15 AM). jarvis-cal accepts {cron: cron_token}.
create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into public.jarvis_config(key, value) values ('cron_token', encode(extensions.gen_random_bytes(18), 'hex'))
on conflict (key) do nothing;

create or replace function public._jarvis_cal_refresh()
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform net.http_post(
    url := 'https://opgpxgvyacsyjdrdcoev.supabase.co/functions/v1/jarvis-cal',
    body := jsonb_build_object('cron', (select value from public.jarvis_config where key = 'cron_token')),
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 30000);
end $$;
revoke all on function public._jarvis_cal_refresh() from public, anon, authenticated;

select cron.schedule('jarvis-calendar-refresh', '*/10 * * * *', 'select public._jarvis_cal_refresh()');
