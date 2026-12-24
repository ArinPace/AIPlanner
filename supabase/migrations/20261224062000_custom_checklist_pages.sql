-- Custom checklist notes participate in the same stable-ID completion transaction.
create or replace function public.planner_event_check_context(p_username text)
returns jsonb language plpgsql set search_path to '' set statement_timeout to '45s' as $function$
declare c public.planner_calendars; p public.planner_planning; file_items jsonb; rev bigint; n jsonb; todo jsonb; work jsonb; todo_fallback jsonb; work_fallback jsonb; custom_notes jsonb:='[]';
begin
 select * into c from public.planner_calendars where username=p_username;
 select * into p from public.planner_planning where username=p_username;
 select state->'files',revision into file_items,rev from public.planner_files where username=p_username;
 if c.username is null or p.username is null or rev is null then raise exception 'Workspace not found' using errcode='P0002'; end if;
 for n in select value from jsonb_array_elements(file_items) loop
  if todo_fallback is null and lower(trim(n->>'name')) in ('to do','to-do','todo') then todo_fallback:=n; end if;
  if work_fallback is null and n->>'folderId' is null and n->>'name'='Work' then work_fallback:=n; end if;
  if n->>'systemRole'='todo' then todo:=n; end if;
  if n->>'systemRole'='work' then work:=n; end if;
  if n->>'systemRole' is null and coalesce(n->'tags','[]'::jsonb) ? 'planner:checklist-page' then custom_notes:=custom_notes||jsonb_build_array(n);end if;
 end loop;
 todo:=coalesce(todo,todo_fallback);work:=coalesce(work,work_fallback);
 if todo is null and work is null and jsonb_array_length(custom_notes)=0 then raise exception 'Canonical note not found' using errcode='P0002';end if;
 return jsonb_build_object('calendar',jsonb_build_object('state',c.state,'revision',c.revision),'planning',jsonb_build_object('state',p.state,'revision',p.revision),'filesRevision',rev,'notes',(case when todo is null then '[]'::jsonb else jsonb_build_array(todo) end)||(case when work is null then '[]'::jsonb else jsonb_build_array(work) end)||custom_notes);
end; $function$;

-- Completion can touch custom pages as well as the two default notes.
do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.planner_commit_event_checks(text,bigint,bigint,bigint,jsonb,jsonb,jsonb)'::regprocedure) into definition;
 if position('jsonb_array_length(p_notes)>2' in definition)>0 then execute replace(definition,'jsonb_array_length(p_notes)>2','jsonb_array_length(p_notes)>100');
 elsif position('jsonb_array_length(p_notes)>100' in definition)=0 then raise exception 'Review completion note limit before migrating';end if;
end; $migration$;

-- Note/page edits and linked calendar/task deletions commit together.
create or replace function public.planner_commit_checklist_page(p_username text,p_files_revision bigint,p_calendar_revision bigint,p_planning_revision bigint,p_note jsonb,p_calendar jsonb,p_planning jsonb,p_delete boolean default false)
returns jsonb language plpgsql set search_path to '' set statement_timeout to '45s' as $function$
declare c public.planner_calendars; f public.planner_files; p public.planner_planning; old_note jsonb; next_items jsonb; next_state jsonb;
begin
 select * into c from public.planner_calendars where username=p_username for update;
 select * into f from public.planner_files where username=p_username for update;
 select * into p from public.planner_planning where username=p_username for update;
 if c.username is null or f.username is null or p.username is null or c.revision<>p_calendar_revision or f.revision<>p_files_revision or p.revision<>p_planning_revision then raise exception 'Workspace changed' using errcode='P0001';end if;
 select value into old_note from jsonb_array_elements(f.state->'files') where value->>'id'=p_note->>'id';
 if p_delete and (old_note is null or old_note->>'systemRole' is not null or not(coalesce(old_note->'tags','[]'::jsonb) ? 'planner:checklist-page')) then raise exception 'Only custom checklist pages can be deleted';end if;
 if old_note is null and (p_note->>'systemRole' is not null or not(coalesce(p_note->'tags','[]'::jsonb) ? 'planner:checklist-page')) then raise exception 'Create a custom checklist page';end if;
 if old_note is not null and old_note->>'systemRole' is distinct from p_note->>'systemRole' then raise exception 'Cannot change a default page role';end if;
 if not p_delete and exists(select 1 from jsonb_array_elements(f.state->'files') item where item->>'id'<>p_note->>'id' and item->>'folderId' is not distinct from p_note->>'folderId' and lower(item->>'name')=lower(p_note->>'name')) then raise exception 'A note with that name already exists';end if;
 select coalesce(jsonb_agg(case when item->>'id'=p_note->>'id' then p_note else item end order by ord),'[]'::jsonb) into next_items from jsonb_array_elements(f.state->'files') with ordinality x(item,ord) where not(p_delete and item->>'id'=p_note->>'id');
 if old_note is null then next_items:=next_items||jsonb_build_array(p_note);end if;
 next_state:=jsonb_set(f.state,'{files}',next_items);
 if octet_length(next_state::text)>(case when p_username in ('arin','arin2') then 26214400 else 4194304 end) then raise exception 'Files workspace storage limit reached';end if;
 if c.state is distinct from p_calendar then update public.planner_calendars set state=p_calendar,revision=revision+1,updated_at=now() where username=p_username returning * into c;end if;
 if f.state is distinct from next_state then update public.planner_files set state=next_state,revision=revision+1,updated_at=now() where username=p_username returning * into f;end if;
 if p.state is distinct from p_planning then update public.planner_planning set state=p_planning,revision=revision+1,updated_at=now() where username=p_username;end if;
 return jsonb_build_object('filesRevision',f.revision,'calendarRevision',c.revision);
end; $function$;
revoke all on function public.planner_commit_checklist_page(text,bigint,bigint,bigint,jsonb,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.planner_commit_checklist_page(text,bigint,bigint,bigint,jsonb,jsonb,jsonb,boolean) to service_role;
