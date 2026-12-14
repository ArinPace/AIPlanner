-- Iterate the workspace JSON in-place. A set-returning JSON scan materializes
-- every note body and spills multi-megabyte workspaces to temporary disk.
-- Read the two small canonical notes once, rather than three parallel Files reads.
create or replace function public.planner_event_check_context(p_username text) returns jsonb
language plpgsql security invoker set search_path='' set statement_timeout='45s' as $$
declare c public.planner_calendars; p public.planner_planning; file_items jsonb; rev bigint; n jsonb; todo jsonb; work jsonb; todo_fallback jsonb; work_fallback jsonb; i integer;
begin
 select * into c from public.planner_calendars where username=p_username;
 select * into p from public.planner_planning where username=p_username;
 select state->'files',revision into file_items,rev from public.planner_files where username=p_username;
 if c.username is null or p.username is null or rev is null then raise exception 'Workspace not found' using errcode='P0002'; end if;
 for i in 0..jsonb_array_length(file_items)-1 loop
  n:=file_items->i;
  if todo_fallback is null and lower(trim(n->>'name')) in ('to do','to-do','todo') then todo_fallback:=n; end if;
  if work_fallback is null and n->>'folderId' is null and n->>'name'='Work' then work_fallback:=n; end if;
  if n->>'systemRole'='todo' then todo:=n; end if;
  if n->>'systemRole'='work' then work:=n; end if;
  exit when todo is not null and work is not null;
 end loop;
 todo:=coalesce(todo,todo_fallback);
 work:=coalesce(work,work_fallback);
 if todo is null and work is null then raise exception 'Canonical note not found' using errcode='P0002'; end if;
 return jsonb_build_object('calendar',jsonb_build_object('state',c.state,'revision',c.revision),'planning',jsonb_build_object('state',p.state,'revision',p.revision),'filesRevision',rev,'notes',(case when todo is null then '[]'::jsonb else jsonb_build_array(todo) end)||(case when work is null then '[]'::jsonb else jsonb_build_array(work) end));
end $$;

-- Server-only, revision-checked atomic completion/link changes. No public proxy.
create or replace function public.planner_commit_event_checks(
 p_username text,p_calendar_revision bigint,p_files_revision bigint,p_planning_revision bigint,
 p_calendar jsonb,p_notes jsonb,p_planning jsonb
) returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='45s' as $$
declare c public.planner_calendars; f public.planner_files; p public.planner_planning; next_state jsonb; new_note jsonb; item_index integer; i integer; note_number integer;
begin
 select * into c from public.planner_calendars where username=p_username for update;
 select * into f from public.planner_files where username=p_username for update;
 select * into p from public.planner_planning where username=p_username for update;
 if c.username is null or f.username is null or p.username is null or c.revision<>p_calendar_revision or f.revision<>p_files_revision or p.revision<>p_planning_revision then
  raise exception 'Workspace changed' using errcode='P0001';
 end if;
 if jsonb_typeof(p_notes)<>'array' or jsonb_array_length(p_notes)>2 then raise exception 'Invalid note updates'; end if;
 next_state:=f.state;
 for note_number in 0..jsonb_array_length(p_notes)-1 loop
  new_note:=p_notes->note_number;
  item_index:=null;
  for i in 0..jsonb_array_length(next_state->'files')-1 loop
   if next_state->'files'->i->>'id'=new_note->>'id' then item_index:=i;exit;end if;
  end loop;
  if item_index is null then raise exception 'Note not found'; end if;
  if next_state->'files'->item_index is distinct from new_note then next_state:=jsonb_set(next_state,array['files',item_index::text],new_note); end if;
 end loop;
 if c.state is distinct from p_calendar then update public.planner_calendars set state=p_calendar,revision=revision+1,updated_at=now() where username=p_username returning * into c; end if;
 if f.state is distinct from next_state then update public.planner_files set state=next_state,revision=revision+1,updated_at=now() where username=p_username returning * into f; end if;
 if p.state is distinct from p_planning then update public.planner_planning set state=p_planning,revision=revision+1,updated_at=now() where username=p_username; end if;
 return jsonb_build_object('calendarRevision',c.revision,'filesRevision',f.revision);
end $$;

notify pgrst,'reload schema';
