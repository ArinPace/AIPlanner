-- Execute in a transaction: the live worker cannot see these test jobs.
begin;
do $$
declare marked boolean; queued integer; state public.planner_review_triggers; account uuid; claim jsonb; second_claim jsonb; checkpoint timestamptz; baseline bigint;
begin
 if exists(select 1 from public.planner_vm_jobs where username='arin' and chat_id=(select id from public.planner_vm_chats where username='arin' and is_main) and status in ('queued','running','waiting','paused')) then raise exception 'Wait until Main Chat is idle before testing dispatch';end if;
 insert into public.planner_review_triggers(username,task_updates,gmail) values('arin',true,true)
 on conflict(username) do update set task_updates=true,gmail=true,pending='{}',last_keys='{}',ready_at=null,first_pending_at=null;
 select sequence into baseline from public.planner_review_triggers where username='arin';
 update public.planner_review_triggers set dispatched_sequence=baseline where username='arin';
 insert into public.planner_note_history(username,note_id,name,kind,changed_fields,"before","after",files_revision) values
 ('arin','test-todo','Test','updated',array['content'],'{"content":"- [ ] [urgency:90] Test"}','{"content":"- [x] [urgency:90] Test"}',1),
 ('arin','test-work','Test','updated',array['content'],'{"content":"- [ ] Work"}','{"content":"- [x] Work"}',2);
 marked=public.planner_mark_review_event('arin','task','test-revision-1','{"noteId":"test-todo","revision":1}');
 if not marked then raise exception 'First task change was not recorded';end if;
 marked=public.planner_mark_review_event('arin','task','test-revision-1','{"noteId":"test-todo","revision":1}');
 if marked then raise exception 'Duplicate save triggered another review';end if;
 perform public.planner_mark_review_event('arin','work','test-revision-2','{"noteId":"test-work","revision":2}');
 select * into state from public.planner_review_triggers where username='arin';
 if state.sequence<>baseline+2 or (select count(*) from jsonb_object_keys(state.pending))<>2 then raise exception 'Task/Work edits were not coalesced';end if;
 queued=public.planner_dispatch_review_events('arin');
 if queued<>0 then raise exception 'Review started before the quiet period';end if;
 update public.planner_review_triggers set ready_at=now()-interval '1 second' where username='arin';
 queued=public.planner_dispatch_review_events('arin');
 if queued<>1 then raise exception 'Expected exactly one batched review, got %',queued;end if;
 queued=public.planner_dispatch_review_events('arin');
 if queued<>0 then raise exception 'Duplicate dispatch created another job';end if;
 perform public.planner_mark_review_event('arin','task','test-revision-3','{"noteId":"test-todo","revision":3}');
 update public.planner_review_triggers set ready_at=now()-interval '1 second' where username='arin';
 queued=public.planner_dispatch_review_events('arin');
 if queued<>0 then raise exception 'An overlapping review was launched';end if;
 select * into state from public.planner_review_triggers where username='arin';
 if state.sequence<=state.dispatched_sequence then raise exception 'Edit during a review was lost';end if;
 select id into account from public.planner_google_accounts where username='arin' and read_enabled limit 1;
 if account is not null then
  delete from public.planner_gmail_cursors where username='arin' and account_id=account;
  claim=public.planner_claim_gmail_check('arin',account);
  second_claim=public.planner_claim_gmail_check('arin',account);
  if claim is null or second_claim is not null then raise exception 'Gmail lease did not prevent duplicate polling';end if;
  checkpoint=(claim->>'checkpoint_at')::timestamptz;
  perform public.planner_finish_gmail_check('arin',account,(claim->>'lease')::uuid,null,'[]','Temporary test failure');
  if exists(select 1 from public.planner_gmail_cursors where username='arin' and account_id=account and (checkpoint_at<>checkpoint or failures<>1 or history_id is not null)) then raise exception 'Failure advanced the Gmail checkpoint';end if;
  update public.planner_gmail_cursors set next_check_at=now()-interval '1 second' where username='arin' and account_id=account;
  claim=public.planner_claim_gmail_check('arin',account);
  perform public.planner_finish_gmail_check('arin',account,(claim->>'lease')::uuid,'100','["message-a","message-b"]',null);
  if not exists(select 1 from public.planner_gmail_cursors where username='arin' and account_id=account and history_id='100' and failures=0 and cardinality(recent_ids)=2) then raise exception 'Successful Gmail check failed to save atomically';end if;
  if not exists(select 1 from public.planner_review_triggers where username='arin' and pending ? ('gmail:'||account::text)) then raise exception 'New mail did not queue an agent review';end if;
 end if;
 if has_function_privilege('anon','public.planner_dispatch_review_events(text)','EXECUTE') or has_function_privilege('authenticated','public.planner_finish_gmail_check(text,uuid,uuid,text,jsonb,text)','EXECUTE') then raise exception 'Trigger functions are publicly executable';end if;
end $$;
select 'PASS: atomic notifications, batching, deduplication, quiet period, overlap protection, retained edits, mailbox leases, recovery and private permissions' as result;
rollback;
