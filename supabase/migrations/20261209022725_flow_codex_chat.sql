alter table public.planner_vm_chats add column if not exists is_flow boolean not null default false;
create unique index if not exists planner_vm_chats_one_flow on public.planner_vm_chats(username) where is_flow and deleted_at is null;

create or replace function public.planner_ensure_flow_chat(p_username text) returns uuid
language plpgsql security definer set search_path = public as $$
declare chat_id uuid;
begin
 insert into public.planner_vm_chats(username,title,pinned,is_flow)
 values(p_username,'Flow Chat',true,true)
 on conflict (username) where is_flow and deleted_at is null
 do update set archived=false,pinned=true
 returning id into chat_id;
 return chat_id;
end;
$$;
revoke all on function public.planner_ensure_flow_chat(text) from public,anon,authenticated;
grant execute on function public.planner_ensure_flow_chat(text) to service_role;
