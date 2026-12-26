-- Kitchen presence: Home Assistant reports the room as occupied (on) or empty (off), and the tablet dims when it's empty.
-- Home Assistant keeps the token; jarvis_config 'presence_token_sha256' holds only its SHA-256 (hex). It can only set this one value.
create or replace function public.jarvis_presence_set(p_token text, p_state text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare t text; s text; old jsonb;
begin
  select value into t from public.jarvis_config where key = 'presence_token_sha256';
  if coalesce(t, '') = '' or encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') is distinct from t then raise exception 'locked'; end if;
  s := case lower(coalesce(p_state, '')) when 'on' then 'on' when 'off' then 'off' else 'unknown' end;
  select value into old from public.jarvis_cache where key = 'presence';
  insert into public.jarvis_cache (key, value, updated_at)
  values ('presence', jsonb_build_object('state', s, 'since', case when old->>'state' = s then old->>'since' else now()::text end), now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
end $$;

-- Seconds instead of timestamps, so a tablet with a wrong clock still behaves.
create or replace function public.jarvis_presence(p_code text)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return (select json_build_object('state', value->>'state',
      'for', extract(epoch from now() - (value->>'since')::timestamptz)::int,
      'age', extract(epoch from now() - updated_at)::int)
    from public.jarvis_cache where key = 'presence');
end $$;

revoke all on function public.jarvis_presence_set(text, text) from public;
revoke all on function public.jarvis_presence(text) from public;
grant execute on function public.jarvis_presence_set(text, text) to anon, authenticated;
grant execute on function public.jarvis_presence(text) to anon, authenticated;
