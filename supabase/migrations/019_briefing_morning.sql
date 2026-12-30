-- The morning briefing's data file is picked up from its published address (jarvis_config brief_morning_url) every 10 minutes,
-- so the page has it even when the Mac can't read the notes folder. An older day never replaces a newer one.
create or replace function public._brief_morning() returns void language plpgsql security definer set search_path = public as $$
declare u text; r text; v jsonb;
begin
  select value into u from jarvis_config where key = 'brief_morning_url';
  if u is null then return; end if;
  select value into r from jarvis_config where key = 'brief_morning_req';
  if r is not null then
    begin
      select content::jsonb into v from net._http_response where id = r::bigint and status_code = 200;
    exception when others then v := null; end;
    if v ? 'date' then
      insert into brief_doc(key, value) values ('morning', v)
      on conflict (key) do update set value = excluded.value, updated_at = clock_timestamp()
        where brief_doc.value is distinct from excluded.value and coalesce(brief_doc.value->>'date', '') <= excluded.value->>'date';
    end if;
  end if;
  insert into jarvis_config(key, value) values ('brief_morning_req', net.http_get(u)::text)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public._brief_morning() from public, anon, authenticated;
select cron.schedule('briefing-morning', '*/10 * * * *', 'select public._brief_morning()');
