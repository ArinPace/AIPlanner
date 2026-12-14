-- Server-only, revision-checked atomic completion/link changes. No public proxy.
create or replace function public.planner_commit_event_checks(
 p_username text,p_calendar_revision bigint,p_files_revision bigint,p_planning_revision bigint,
 p_calendar jsonb,p_notes jsonb,p_planning jsonb
) returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='45s' as $$
declare c public.planner_calendars; f public.planner_files; p public.planner_planning; next_state jsonb; new_note jsonb; item_index integer; i integer; note_number integer; file_items jsonb; notes_changed boolean:=false;
begin
 select * into c from public.planner_calendars where username=p_username for update;
 select * into f from public.planner_files where username=p_username for update;
 select * into p from public.planner_planning where username=p_username for update;
 if c.username is null or f.username is null or p.username is null or c.revision<>p_calendar_revision or f.revision<>p_files_revision or p.revision<>p_planning_revision then
  raise exception 'Workspace changed' using errcode='P0001';
 end if;
 if jsonb_typeof(p_notes)<>'array' or jsonb_array_length(p_notes)>2 then raise exception 'Invalid note updates'; end if;
 next_state:=f.state;
 file_items:=f.state->'files';
 for note_number in 0..jsonb_array_length(p_notes)-1 loop
  new_note:=p_notes->note_number;
  item_index:=null;
  for i in 0..jsonb_array_length(file_items)-1 loop
   if file_items->i->>'id'=new_note->>'id' then item_index:=i;exit;end if;
  end loop;
  if item_index is null then raise exception 'Note not found'; end if;
  if file_items->item_index is distinct from new_note then file_items:=jsonb_set(file_items,array[item_index::text],new_note);notes_changed:=true;end if;
 end loop;
 if notes_changed then next_state:=jsonb_set(f.state,'{files}',file_items);end if;
 if c.state is distinct from p_calendar then update public.planner_calendars set state=p_calendar,revision=revision+1,updated_at=now() where username=p_username returning * into c; end if;
 if f.state is distinct from next_state then update public.planner_files set state=next_state,revision=revision+1,updated_at=now() where username=p_username returning * into f; end if;
 if p.state is distinct from p_planning then update public.planner_planning set state=p_planning,revision=revision+1,updated_at=now() where username=p_username; end if;
 return jsonb_build_object('calendarRevision',c.revision,'filesRevision',f.revision);
end $$;

notify pgrst,'reload schema';
