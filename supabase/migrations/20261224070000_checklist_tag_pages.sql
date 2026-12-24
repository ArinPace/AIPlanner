create or replace function public.planner_commit_checklist_tag_pages(p_username text,p_calendar_revision bigint,p_files_revision bigint,p_planning_revision bigint,p_calendar jsonb,p_notes jsonb,p_remove_ids jsonb,p_planning jsonb)
returns jsonb language plpgsql set search_path to '' set statement_timeout to '45s' as $function$
declare c public.planner_calendars;f public.planner_files;p public.planner_planning;items jsonb;note jsonb;old_note jsonb;idx integer;
begin
 select * into c from public.planner_calendars where username=p_username for update;
 select * into f from public.planner_files where username=p_username for update;
 select * into p from public.planner_planning where username=p_username for update;
 if c.username is null or f.username is null or p.username is null or c.revision<>p_calendar_revision or f.revision<>p_files_revision or p.revision<>p_planning_revision then raise exception 'Workspace changed' using errcode='P0001';end if;
 if jsonb_typeof(p_notes)<>'array' or jsonb_array_length(p_notes)>102 or jsonb_typeof(p_remove_ids)<>'array' then raise exception 'Invalid checklist pages';end if;
 if exists(select 1 from jsonb_array_elements(f.state->'files') n where p_remove_ids ? (n->>'id') and (n->>'systemRole' is not null or not(coalesce(n->'tags','[]'::jsonb) ? 'planner:checklist-page'))) then raise exception 'Default notes cannot be deleted';end if;
 select coalesce(jsonb_agg(n order by ord),'[]'::jsonb) into items from jsonb_array_elements(f.state->'files') with ordinality x(n,ord) where not(p_remove_ids ? (n->>'id'));
 for note in select value from jsonb_array_elements(p_notes) loop
  select n,ord::integer-1 into old_note,idx from jsonb_array_elements(items) with ordinality x(n,ord) where n->>'id'=note->>'id';
  if old_note is null then
   if note->>'systemRole' is not null or not(coalesce(note->'tags','[]'::jsonb) ? 'planner:checklist-page') then raise exception 'Only custom pages can be added';end if;
   items:=items||jsonb_build_array(note);
  else
   if old_note->>'systemRole' is distinct from note->>'systemRole' then raise exception 'Cannot change a default note role';end if;
   items:=jsonb_set(items,array[idx::text],note);
  end if;
 end loop;
 if octet_length(jsonb_set(f.state,'{files}',items)::text)>(case when p_username in ('arin','arin2') then 26214400 else 4194304 end) then raise exception 'Files workspace storage limit reached';end if;
 if c.state is distinct from p_calendar then update public.planner_calendars set state=p_calendar,revision=revision+1,updated_at=now() where username=p_username returning * into c;end if;
 if f.state->'files' is distinct from items then update public.planner_files set state=jsonb_set(state,'{files}',items),revision=revision+1,updated_at=now() where username=p_username returning * into f;end if;
 if p.state is distinct from p_planning then update public.planner_planning set state=p_planning,revision=revision+1,updated_at=now() where username=p_username;end if;
 return jsonb_build_object('calendarRevision',c.revision,'filesRevision',f.revision);
end; $function$;
revoke all on function public.planner_commit_checklist_tag_pages(text,bigint,bigint,bigint,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.planner_commit_checklist_tag_pages(text,bigint,bigint,bigint,jsonb,jsonb,jsonb,jsonb) to service_role;
