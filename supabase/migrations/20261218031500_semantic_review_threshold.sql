-- Semantic save-time filter: no polling and no agent run for formatting/reordering.
create or replace function public.planner_review_note_fingerprint(p_note jsonb,p_urgent_only boolean) returns jsonb
language sql immutable set search_path='' as $$
 with lines as(select line,ordinality,regexp_match(line,'^[[:space:]]*(?:[-+*]|[0-9]+[.)])[[:space:]]+\[([ xX])\][[:space:]]+(.+)$') m from regexp_split_to_table(coalesce(p_note->>'content',''),E'\n') with ordinality t(line,ordinality)),
 rows as(select *,coalesce((regexp_match(line,'\[urgency:([0-9]{1,2})\]'))[1]::integer,0) urgency,
 trim(regexp_replace(regexp_replace(regexp_replace(line,'\[(item:[^]]+|urgency:[0-9]{1,2})\][[:space:]]*','','g'),'[*_`~#]','','g'),'[[:space:]]+',' ','g')) plain from lines),
 tasks as(select jsonb_build_array(lower(m[1])='x',urgency,trim(regexp_replace(regexp_replace(regexp_replace(m[2],'\[(item:[^]]+|urgency:[0-9]{1,2})\][[:space:]]*','','g'),'[*_`~#]','','g'),'[[:space:]]+',' ','g'))) item from rows where m is not null and (not p_urgent_only or urgency>85))
 select jsonb_build_array(coalesce((select jsonb_agg(item order by item::text) from tasks),'[]'),case when p_urgent_only then '[]'::jsonb else coalesce((select jsonb_agg(plain order by ordinality) from rows where m is null and plain<>''),'[]') end)
$$;
revoke all on function public.planner_review_note_fingerprint(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.planner_review_note_fingerprint(jsonb,boolean) to service_role;
create or replace function public.planner_mark_review_event(p_username text,p_source text,p_key text,p_payload jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
declare current public.planner_review_triggers; source_key text; merged jsonb; previous_note jsonb; next_note jsonb;
begin
 if p_source not in ('task','work','gmail') or length(p_key)>200 or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid review event';end if;
 if p_source in ('task','work') then
  select h.before,h.after into previous_note,next_note from public.planner_note_history h
  where h.username=p_username and h.note_id=p_payload->>'noteId' and h.files_revision=(p_payload->>'revision')::bigint order by h.id desc limit 1;
  if not found or public.planner_review_note_fingerprint(previous_note,p_source='task')=public.planner_review_note_fingerprint(next_note,p_source='task') then return false;end if;
 end if;
 select * into current from public.planner_review_triggers where username=p_username for update;
 if not found or (p_source='gmail' and not current.gmail) or (p_source<>'gmail' and not current.task_updates) then return false;end if;
 source_key=p_source||':'||coalesce(p_payload->>'accountId',p_payload->>'noteId','');
 if current.last_keys->>source_key=p_key then return false;end if;
 merged=p_payload||jsonb_build_object('source',p_source);
 if p_source='gmail' and current.pending ? source_key then
  merged=merged||jsonb_build_object('messageIds',(select coalesce(jsonb_agg(distinct value),'[]') from jsonb_array_elements(coalesce(current.pending->source_key->'messageIds','[]')||coalesce(p_payload->'messageIds','[]'))));
 end if;
 update public.planner_review_triggers set sequence=sequence+1,
  pending=jsonb_set(pending,array[source_key],merged),last_keys=jsonb_set(last_keys,array[source_key],to_jsonb(p_key)),
  first_pending_at=coalesce(first_pending_at,now()),ready_at=now()+interval '20 seconds',updated_at=now()
 where username=p_username;
 return true;
end $$;
