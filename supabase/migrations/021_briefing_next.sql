-- Next priorities: what to start with the next time an area comes up, and one priority for a day.
--   brief_state 'next': { "<area>": { id, t, at }, "day:<date>": { id, t, k, at } }. No id means it was typed in by hand.
alter table public.brief_state drop constraint if exists brief_state_key_check;
alter table public.brief_state add constraint brief_state_key_check check (key in ('adj','pst','mus','prayed','dec','next'));

-- The briefing's own connector for Claude and the iPhone widget (functions/briefing-mcp). Its address holds a secret that
-- is made here on first use, and is only shown to someone with the briefing code. p_new replaces it, which turns the old one off.
create or replace function public.brief_connect(p_code text, p_new boolean default false)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  if p_new then delete from jarvis_config where key = 'brief_mcp_token'; end if;
  insert into jarvis_config(key, value) values ('brief_mcp_token', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (key) do nothing;
  select value into t from jarvis_config where key = 'brief_mcp_token';
  return json_build_object('path', '/functions/v1/briefing-mcp/' || t);
end $$;
revoke all on function public.brief_connect(text, boolean) from public;
grant execute on function public.brief_connect(text, boolean) to anon, authenticated;

-- The connector's way to change one field of 'next'. Only the connector (service role) can call it.
create or replace function public._brief_next(p_field text, p_value jsonb)
returns void language sql security definer set search_path = public as $$
  insert into brief_state(key, value) values ('next', jsonb_strip_nulls(jsonb_build_object(p_field, p_value)))
  on conflict (key) do update set updated_at = clock_timestamp(),
    value = case when p_value is null or p_value = 'null'::jsonb then brief_state.value - p_field else brief_state.value || jsonb_build_object(p_field, p_value) end;
$$;
revoke all on function public._brief_next(text, jsonb) from public, anon, authenticated;
grant execute on function public._brief_next(text, jsonb) to service_role;
