create table public.planner_flow_x_apps (
 username text primary key references public.planner_accounts(username) on delete cascade,
 client_id text not null,
 secret_cipher text,
 updated_at timestamptz not null default now()
);
create table public.planner_flow_x_oauth (
 id uuid primary key default gen_random_uuid(),
 username text not null references public.planner_accounts(username) on delete cascade,
 receiver_id uuid not null references public.planner_flow_receivers(id) on delete cascade,
 grant_id uuid not null references public.planner_flow_link_grants(id) on delete cascade,
 state_hash text not null unique,
 start_hash text not null,
 verifier_cipher text,
 browser_hash text,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '10 minutes'),
 started_at timestamptz,
 consumed_at timestamptz
);
alter table public.planner_flow_x_apps enable row level security;
alter table public.planner_flow_x_oauth enable row level security;
revoke all on public.planner_flow_x_apps,public.planner_flow_x_oauth from anon,authenticated;
grant all on public.planner_flow_x_apps,public.planner_flow_x_oauth to service_role;
alter table public.planner_flow_jobs drop constraint planner_flow_jobs_kind_check;
alter table public.planner_flow_jobs add constraint planner_flow_jobs_kind_check check(kind in ('import','input','read','oauth'));
