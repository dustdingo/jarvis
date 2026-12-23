-- Photo card: jarvis-photos (edge function) refreshes jarvis_cache 'photos' hourly from the shared album
-- in jarvis_config 'photos_album'. The tablet asks for a random handful at a time.
create or replace function public._jarvis_photos_refresh()
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform net.http_post(
    url := 'https://opgpxgvyacsyjdrdcoev.supabase.co/functions/v1/jarvis-photos',
    body := jsonb_build_object('cron', (select value from public.jarvis_config where key = 'cron_token')),
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 30000);
end $$;

select cron.schedule('jarvis-photos-refresh', '7 * * * *', 'select public._jarvis_photos_refresh()');

create or replace function public.jarvis_photos(p_code text, p_n int default 12)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return (select coalesce(json_agg(p), '[]') from (
    select p from public.jarvis_cache c, jsonb_array_elements(c.value->'photos') p
    where c.key = 'photos' order by random() limit least(coalesce(p_n, 12), 40)) x);
end $$;
grant execute on function public.jarvis_photos(text,int) to anon, authenticated;
