-- Only Goals is permanent. Checklist identity is the note/tag binding, never its name.
create or replace function public.planner_protect_planning_notes() returns trigger
language plpgsql set search_path='' as $$
declare item jsonb; required_id text; goals_count integer:=0;items jsonb;previous jsonb;labels jsonb;binding jsonb;i integer;
begin
 if old.state->'files' is not distinct from new.state->'files' then return new;end if;
 -- Old imports/history restores may still carry retired roles. Normalize them on write.
 items:=coalesce(new.state->'files','[]'::jsonb);
 for i in 0..jsonb_array_length(items)-1 loop
  item:=items->i;
  if item->>'systemRole' in ('todo','work') then
   labels:=coalesce(item->'tags','[]'::jsonb);
   if not(labels ? 'planner:checklist-page') then labels:=labels||jsonb_build_array('planner:checklist-page');end if;
   if not exists(select 1 from jsonb_array_elements_text(labels) label where label ~ '^tag:[0-9a-f-]{36}$') then
    select value into previous from jsonb_array_elements(coalesce(old.state->'files','[]'::jsonb)) where value->>'id'=item->>'id';
    for binding in select value from jsonb_array_elements(coalesce(previous->'tags','[]'::jsonb)) where value#>>'{}' ~ '^tag:[0-9a-f-]{36}$' loop labels:=labels||jsonb_build_array(binding);end loop;
   end if;
   items:=jsonb_set(items,array[i::text],(item-'systemRole')||jsonb_build_object('tags',labels));
  end if;
 end loop;
 new.state:=jsonb_set(new.state,'{files}',items);
 for item in select value from jsonb_array_elements(coalesce(old.state->'files','[]'::jsonb)) loop
  if item->>'systemRole'='goals' then
   required_id:=item->>'id';
   if not exists(select 1 from jsonb_array_elements(coalesce(new.state->'files','[]'::jsonb)) n where n->>'id'=required_id and n->>'systemRole'='goals' and n->>'format'='note') then raise exception 'Goals is a permanent planning note.';end if;
  end if;
 end loop;
 select count(*) into goals_count from jsonb_array_elements(coalesce(new.state->'files','[]'::jsonb)) n where n->>'systemRole'='goals';
 if goals_count>1 then raise exception 'There can be only one Goals system note.';end if;
 return new;
end $$;

-- Preserve existing note IDs, bodies, rich text, planning sources and event links.
do $$
declare workspace record; calendar jsonb; items jsonb; item jsonb; tags jsonb; tag jsonb; binding text; role text; next_tags jsonb; i integer;
begin
 for workspace in select username,state from public.planner_files where jsonb_path_exists(state,'$.files[*] ? (@.systemRole == "todo" || @.systemRole == "work")') for update loop
  select state into calendar from public.planner_calendars where username=workspace.username for update;
  tags:=coalesce(calendar->'tags','[]'::jsonb);items:=workspace.state->'files';
  for i in 0..jsonb_array_length(items)-1 loop
   item:=items->i;role:=item->>'systemRole';
   if role not in ('todo','work') or role is null then continue;end if;
   select substring(value from 5) into binding from jsonb_array_elements_text(coalesce(item->'tags','[]'::jsonb)) where value ~ '^tag:[0-9a-f-]{36}$' limit 1;
   select value into tag from jsonb_array_elements(tags) where value->>'id'=binding;
   if tag is null then
    select value into tag from jsonb_array_elements(tags) where lower(trim(value->>'name'))=any(case when role='todo' then array['tasks','to-do','to do','todo'] else array['work'] end) limit 1;
   end if;
   if tag is null and calendar is not null then
    tag:=jsonb_build_object('id',gen_random_uuid()::text,'name',case when role='todo' then 'Tasks' else item->>'name' end,'color',coalesce(item->>'color',case when role='todo' then '#d50000' else '#1a73e8' end));tags:=tags||jsonb_build_array(tag);
   end if;
   select coalesce(jsonb_agg(value),'[]'::jsonb) into next_tags from jsonb_array_elements(coalesce(item->'tags','[]'::jsonb)) where value#>>'{}' !~ '^tag:[0-9a-f-]{36}$' and value#>>'{}'<>'planner:checklist-page';
   next_tags:=next_tags||jsonb_build_array('planner:checklist-page');
   if tag is not null then next_tags:=next_tags||jsonb_build_array('tag:'||(tag->>'id'));end if;
   item:=(item-'systemRole')||jsonb_build_object('tags',next_tags,'updatedAt',now());
   items:=jsonb_set(items,array[i::text],item);
  end loop;
  update public.planner_files set state=jsonb_set(state,'{files}',items),revision=revision+1,updated_at=now() where username=workspace.username;
  if calendar is not null and tags is distinct from calendar->'tags' then update public.planner_calendars set state=jsonb_set(state,'{tags}',tags),revision=revision+1,updated_at=now() where username=workspace.username;end if;
 end loop;
end $$;

-- Setup may ensure Goals, but must never recreate a deleted Tasks/Work tag or page.
create or replace function public.planner_ensure_planning_notes(p_username text) returns void
language plpgsql set search_path='' as $$
declare workspace public.planner_files; items jsonb; chosen integer; i integer;
begin
 select * into workspace from public.planner_files where username=p_username;
 if not found or jsonb_path_exists(workspace.state,'$.files[*] ? (@.systemRole == "goals")') then return;end if;
 select * into workspace from public.planner_files where username=p_username for update;
 if jsonb_path_exists(workspace.state,'$.files[*] ? (@.systemRole == "goals")') then return;end if;
 items:=coalesce(workspace.state->'files','[]'::jsonb);
 for i in 0..jsonb_array_length(items)-1 loop
  if lower(trim(items->i->>'name'))='goals' then chosen:=i;exit;end if;
 end loop;
 if chosen is null then items:=items||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'folderId',null,'name','Goals','content','','format','note','systemRole','goals','updatedAt',now()));
 else items:=jsonb_set(items,array[chosen::text],items->chosen||jsonb_build_object('systemRole','goals','format','note'));end if;
 update public.planner_files set state=jsonb_set(state,'{files}',items),revision=revision+1,updated_at=now() where username=p_username;
end $$;

-- An account with no checklist pages is valid.
create or replace function public.planner_event_check_context(p_username text) returns jsonb
language plpgsql set search_path='' set statement_timeout='45s' as $$
declare c public.planner_calendars;p public.planner_planning;f public.planner_files;notes jsonb:='[]';item jsonb;
begin
 select * into c from public.planner_calendars where username=p_username;
 select * into p from public.planner_planning where username=p_username;
 select * into f from public.planner_files where username=p_username;
 if c.username is null or p.username is null or f.username is null then raise exception 'Workspace not found' using errcode='P0002';end if;
 for item in select value from jsonb_array_elements(coalesce(f.state->'files','[]'::jsonb)) loop
  if coalesce(item->'tags','[]'::jsonb) ? 'planner:checklist-page' or item->>'systemRole' in ('todo','work') then notes:=notes||jsonb_build_array(item);end if;
 end loop;
 return jsonb_build_object('calendar',jsonb_build_object('state',c.state,'revision',c.revision),'planning',jsonb_build_object('state',p.state,'revision',p.revision),'filesRevision',f.revision,'notes',notes);
end $$;

create or replace function public.planner_planning_todo(p_username text) returns jsonb
language plpgsql stable set search_path='' as $$
declare f public.planner_files;notes jsonb:='[]';item jsonb;
begin
 select * into f from public.planner_files where username=p_username;
 if not found then return null;end if;
 for item in select value from jsonb_array_elements(coalesce(f.state->'files','[]'::jsonb)) loop
  if coalesce(item->'tags','[]'::jsonb) ? 'planner:checklist-page' or item->>'systemRole' in ('todo','work') then notes:=notes||jsonb_build_array(item);end if;
 end loop;
 return jsonb_build_object('revision',f.revision,'folders','[]'::jsonb,'documents','[]'::jsonb,'files',notes);
end $$;
delete from public.planner_files_read_cache where kind='todo';

-- Calendar completion reviews treat every checklist page alike, regardless of name.
create or replace function public.planner_commit_user_event_checks(p_username text,p_calendar_revision bigint,p_files_revision bigint,p_planning_revision bigint,p_calendar jsonb,p_notes jsonb,p_planning jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare saved jsonb;note jsonb;
begin
 saved:=public.planner_commit_event_checks(p_username,p_calendar_revision,p_files_revision,p_planning_revision,p_calendar,p_notes,p_planning);
 if (saved->>'filesRevision')::bigint<>p_files_revision then
  for note in select value from jsonb_array_elements(p_notes) loop
   perform public.planner_mark_review_event(p_username,'task',saved->>'filesRevision',jsonb_build_object('noteId',note->>'id','revision',saved->'filesRevision'));
  end loop;
 end if;
 return saved;
end $$;
notify pgrst,'reload schema';
