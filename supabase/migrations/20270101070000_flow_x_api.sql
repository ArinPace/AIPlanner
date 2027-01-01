alter table public.planner_flow_x_oauth alter column receiver_id drop not null;
alter table public.planner_flow_x_oauth alter column grant_id drop not null;
create table public.planner_x_connections (
 username text primary key references public.planner_accounts(username) on delete cascade,
 credentials text not null,
 connected_at timestamptz not null default now(),
 refresh_lease_until timestamptz,
 last_error text
);
alter table public.planner_x_connections enable row level security;
revoke all on public.planner_x_connections from anon,authenticated;
grant all on public.planner_x_connections to service_role;
