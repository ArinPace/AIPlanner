-- All notification/history changes roll back; no jobs are dispatched.
begin;
do $$
declare marked boolean;
begin
 insert into public.planner_note_history(username,note_id,name,kind,changed_fields,"before","after",files_revision) values
 ('arin','review-policy-test-low','Test','updated',array['content'],'{"content":"- [ ] [urgency:85] Task"}','{"content":"- [x] [urgency:85] Task"}',900001),
 ('arin','review-policy-test-urgent','Test','updated',array['content'],'{"content":"- [ ] [urgency:86] Task"}','{"content":"- [x] [urgency:86] Task"}',900002),
 ('arin','review-policy-test-format','Test','updated',array['content'],'{"content":"- [ ] [urgency:90] Task"}','{"content":"- [ ] [urgency:90] **Task**"}',900003),
 ('arin','review-policy-test-work','Test','updated',array['content'],'{"content":"- [ ] [urgency:20] Task"}','{"content":"- [x] [urgency:20] Task"}',900004);
 marked=public.planner_mark_review_event('arin','task','policy-low','{"noteId":"review-policy-test-low","revision":900001}');
 if marked then raise exception 'Urgency 85 incorrectly queued review';end if;
 marked=public.planner_mark_review_event('arin','task','policy-high','{"noteId":"review-policy-test-urgent","revision":900002}');
 if not marked then raise exception 'Urgency 86 did not queue review';end if;
 marked=public.planner_mark_review_event('arin','task','policy-format','{"noteId":"review-policy-test-format","revision":900003}');
 if marked then raise exception 'Formatting incorrectly queued review';end if;
 marked=public.planner_mark_review_event('arin','work','policy-work','{"noteId":"review-policy-test-work","revision":900004}');
 if not marked then raise exception 'Work change did not queue review';end if;
end $$;
select 'PASS: only urgent Tasks and actual Work changes queue reviews; all changes rolled back' result;
rollback;
