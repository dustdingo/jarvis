-- The Mac installer makes its own token and registers the token's SHA-256 here, using the briefing code. The token never leaves the Mac otherwise.
create or replace function public.brief_mac_setup(p_code text, p_sha text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not public._brief_ok(p_code) then return json_build_object('error', 'locked'); end if;
  if coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then return json_build_object('error', 'bad'); end if;
  insert into jarvis_config(key, value) values ('brief_mac_sha256', p_sha) on conflict (key) do update set value = excluded.value;
  return json_build_object('ok', true);
end $$;
revoke all on function public.brief_mac_setup(text, text) from public;
grant execute on function public.brief_mac_setup(text, text) to anon, authenticated;
