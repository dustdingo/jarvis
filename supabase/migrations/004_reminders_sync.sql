-- Two-way sync between Jarvis family to-dos and the shared Apple Reminders list "Chores".
-- A script on the Mac Mini calls jarvis_reminders_sync every 2 minutes with a private token.
alter table public.jarvis_items
  add column if not exists ext_id text unique,          -- Reminders id once linked
  add column if not exists dirty boolean not null default true,   -- changed in Jarvis, not yet pushed
  add column if not exists deleted boolean not null default false; -- removed in Jarvis, waiting to be completed in Reminders
update public.jarvis_items set dirty = true where ext_id is null;

create or replace function public.jarvis_item_add(p_code text, p_list text, p_title text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare nid uuid;
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  insert into public.jarvis_items(list, title, dirty) values (p_list, btrim(p_title), true) returning id into nid;
  return nid;
end $$;

create or replace function public.jarvis_item_set(p_code text, p_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  update public.jarvis_items set done = p_done, done_at = case when p_done then now() end, dirty = true where id = p_id;
end $$;

create or replace function public.jarvis_item_remove(p_code text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  delete from public.jarvis_items where id = p_id and ext_id is null;
  update public.jarvis_items set deleted = true, dirty = true where id = p_id;
end $$;

create or replace function public.jarvis_get(p_code text, p_from date, p_to date)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._code_ok(p_code) then raise exception 'locked'; end if;
  return json_build_object(
    'kids', (select coalesce(json_agg(json_build_object('id',k.id,'name',k.name,'school',i.school,'hair_up_days',coalesce(i.hair_up_days,'{}')) order by k.ord),'[]')
             from public.kids k left join public.jarvis_kid_info i on i.kid_id = k.id),
    'lunch', (select coalesce(json_agg(l),'[]') from public.jarvis_lunch l where l.day between p_from and p_to),
    'menu', (select coalesce(json_agg(m),'[]') from public.jarvis_menu m where m.day between p_from and p_to),
    'items', (select coalesce(json_agg(json_build_object('id',x.id,'list',x.list,'title',x.title,'done',x.done,'created_at',x.created_at,'done_at',x.done_at) order by x.done, x.created_at),'[]')
              from public.jarvis_items x where not x.deleted and (not x.done or x.done_at > now() - interval '1 day')),
    'countdowns', (select coalesce(json_agg(c order by c.day),'[]') from public.jarvis_countdowns c
                   where c.day >= (now() at time zone 'America/New_York')::date),
    'school', (select coalesce(json_agg(s order by s.day),'[]') from public.jarvis_school_calendar s where s.day between p_from and p_to),
    'verse', (select value from public.jarvis_cache where key = 'verse'),
    'server_time', now());
end $$;

-- p_items: every reminder in the list that is open or was completed in the last 2 days:
--   [{ "id": "...", "title": "...", "done": true|false, "done_at": "ISO time or null" }]
-- Returns what the Mac must do in Reminders: { "create": [{jid,title,done}], "update": [{ext_id,done}] }
create or replace function public.jarvis_reminders_sync(p_token text, p_items jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_create json; v_update json; v_pushed text[];
begin
  if p_token is null or p_token <> (select value from public.jarvis_config where key = 'reminders_token') then
    raise exception 'locked';
  end if;

  -- 1. Changes made in Jarvis go out first and win this round.
  select coalesce(json_agg(json_build_object('jid', id, 'title', title, 'done', done) order by created_at), '[]')
    into v_create from public.jarvis_items where list = 'todo' and ext_id is null and not deleted;
  select coalesce(json_agg(json_build_object('ext_id', ext_id, 'done', done or deleted)), '[]'),
         coalesce(array_agg(ext_id), '{}')
    into v_update, v_pushed from public.jarvis_items where list = 'todo' and ext_id is not null and dirty;
  delete from public.jarvis_items where list = 'todo' and ext_id is not null and deleted;
  update public.jarvis_items set dirty = false where list = 'todo' and ext_id is not null and dirty;

  -- 2. Everything else follows Reminders.
  insert into public.jarvis_items(list, title, done, done_at, ext_id, dirty)
  select 'todo', btrim(i->>'title'), (i->>'done')::boolean,
         case when (i->>'done')::boolean then coalesce(nullif(i->>'done_at','')::timestamptz, now()) end,
         i->>'id', false
    from jsonb_array_elements(p_items) i
   where coalesce(btrim(i->>'title'), '') <> '' and not ((i->>'id') = any(v_pushed))
  on conflict (ext_id) do update
     set title = excluded.title,
         done = excluded.done,
         done_at = case when excluded.done then coalesce(jarvis_items.done_at, excluded.done_at) end
   where not jarvis_items.dirty;

  -- 3. Gone from Reminders (deleted, or completed more than 2 days ago): drop it here too.
  delete from public.jarvis_items x
   where x.list = 'todo' and x.ext_id is not null and not x.dirty
     and not (x.ext_id = any(v_pushed))
     and not exists (select 1 from jsonb_array_elements(p_items) i where i->>'id' = x.ext_id);

  insert into public.jarvis_cache(key, value, updated_at) values ('reminders_sync', json_build_object('at', now(), 'count', jsonb_array_length(p_items))::jsonb, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return json_build_object('create', v_create, 'update', v_update);
end $$;

-- After creating reminders, the Mac reports their ids: [{ "jid": "...", "ext_id": "..." }]
create or replace function public.jarvis_reminders_link(p_token text, p_links jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_token is null or p_token <> (select value from public.jarvis_config where key = 'reminders_token') then
    raise exception 'locked';
  end if;
  update public.jarvis_items x set ext_id = l->>'ext_id', dirty = false
    from jsonb_array_elements(p_links) l where x.id = (l->>'jid')::uuid and x.ext_id is null;
end $$;

grant execute on function public.jarvis_reminders_sync(text, jsonb), public.jarvis_reminders_link(text, jsonb) to anon, authenticated;
