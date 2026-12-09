-- Rollback-only integration check: temporary chat rows are never visible to the worker.
begin;
do $$
declare c uuid; h uuid; first_id uuid; queued_id uuid; later_id uuid; other_chat uuid; outcome jsonb;
begin
 select id into h from public.planner_vm_hosts where username='arin' and revoked_at is null;
 assert h is not null,'Test requires a paired host';
 insert into public.planner_vm_chats(username,title) values('arin','Queue integration check') returning id into c;
 insert into public.planner_vm_chats(username,title) values('arin','Queue ownership check') returning id into other_chat;
 outcome=public.planner_vm_chat_control('arin',c,'queue',null,'Original task');first_id=(outcome->>'id')::uuid;
 assert outcome->>'status'='queued','An idle queue starts immediately';
 update public.planner_vm_jobs set status='running',reply='Saved progress',lease=gen_random_uuid(),lease_until=now()+interval '2 minutes' where id=first_id;
 outcome=public.planner_vm_chat_control('arin',c,'queue',null,'Follow-up','[{"name":"attached.txt"}]','[{"name":"attached.txt","content":"data"}]');queued_id=(outcome->>'id')::uuid;
 assert outcome->>'status'='waiting','Busy sends wait';
 outcome=public.planner_vm_chat_control('arin',c,'queue',null,'Later message');later_id=(outcome->>'id')::uuid;
 begin
  perform public.planner_vm_send_queued_now('arin',other_chat,queued_id);
  raise exception 'Cross-chat promotion unexpectedly succeeded' using errcode='XX000';
 exception when raise_exception then null;
 end;
 outcome=public.planner_vm_send_queued_now('arin',c,queued_id);
 assert outcome->>'status'='queued' and (outcome->>'steered')::boolean,'Selected message is sent now';
 assert (select status='cancelled' and result->>'steered'='true' and lease is null from public.planner_vm_jobs where id=first_id),'Active run is redirected';
 assert (select status='queued' and continuation_context like '%Saved progress%' and attachments->0->>'name'='attached.txt' and attachment_payload->0->>'content'='data' from public.planner_vm_jobs where id=queued_id),'Progress and attachment payload survive';
 assert (select status='waiting' from public.planner_vm_jobs where id=later_id),'Other queued messages remain waiting';
 perform public.planner_vm_send_queued_now('arin',c,queued_id);
 assert (select count(*)=3 from public.planner_vm_jobs where chat_id=c),'Repeated clicks do not duplicate messages';
 update public.planner_vm_jobs set status='completed',finished_at=now() where id=queued_id;
 begin
  perform public.planner_vm_send_queued_now('arin',c,queued_id);
  raise exception 'Completed message unexpectedly restarted' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;
rollback;
