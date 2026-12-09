-- Promote the existing message atomically, without duplicating its attachments or history.
create or replace function public.planner_vm_send_queued_now(p_username text,p_chat uuid,p_job uuid) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare c planner_vm_chats; j planner_vm_jobs; n planner_vm_jobs; h uuid; context text='';
begin
 select id into h from planner_vm_hosts where username=p_username and revoked_at is null for update;
 if h is null then raise exception 'Pair your private computer first'; end if;
 select * into c from planner_vm_chats where id=p_chat and username=p_username and deleted_at is null for update;
 if c.id is null or c.archived then raise exception 'Chat unavailable or archived'; end if;
 select * into n from planner_vm_jobs where id=p_job and username=p_username and chat_id=c.id and host_id=h and kind='chat' for update;
 if n.id is null or n.status not in ('waiting','queued','running') then raise exception 'Queued message unavailable'; end if;
 -- A repeated click or concurrent worker claim must not interrupt the message itself.
 if n.status in ('queued','running') then return jsonb_build_object('id',n.id,'status',n.status); end if;
 select * into j from planner_vm_jobs where username=p_username and chat_id=c.id and status in ('queued','running','paused') for update;
 if j.id is not null then
  if j.kind not in ('chat','sync') then raise exception 'This task cannot be steered'; end if;
  context=left(j.continuation_context||E'\nPrevious user request: '||j.message||E'\nSaved assistant progress: '||j.reply,100000);
  update planner_vm_jobs set status='cancelled',finished_at=now(),lease=null,lease_until=null,result=result||'{"steered":true}'::jsonb where id=j.id;
 end if;
 update planner_vm_jobs set status='queued',thread_id=coalesce(j.thread_id,c.thread_id),continuation_context=context,
  fork_thread_id=case when c.thread_id is null then c.fork_thread_id end,
  fork_turn_id=case when c.thread_id is null then c.fork_turn_id end,
  branch_history=case when c.thread_id is null then c.branch_history else '[]'::jsonb end
 where id=n.id returning * into n;
 update planner_vm_chats set updated_at=now() where id=c.id;
 return jsonb_build_object('id',n.id,'status',n.status,'steered',j.id is not null);
end $$;
revoke all on function public.planner_vm_send_queued_now(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.planner_vm_send_queued_now(text,uuid,uuid) to service_role;
