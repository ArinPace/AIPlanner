create table public.planner_flow_receivers (
 id uuid primary key default gen_random_uuid(),
 username text references public.planner_accounts(username) on delete cascade,
 token_hash text not null unique check(length(token_hash)=64),
 label text not null check(length(label)<=120),
 fingerprint text not null check(length(fingerprint)=12),
 created_at timestamptz not null default now(),
 pairing_expires_at timestamptz not null default (now()+interval '15 minutes'),
 heartbeat_at timestamptz,
 state jsonb not null default '{}',
 revoked_at timestamptz
);
create unique index planner_flow_receiver_owner on public.planner_flow_receivers(username) where username is not null and revoked_at is null;
create table public.planner_flow_link_grants (
 id uuid primary key default gen_random_uuid(),
 username text not null references public.planner_accounts(username) on delete cascade,
 receiver_id uuid not null references public.planner_flow_receivers(id) on delete cascade,
 token_hash text not null unique,
 expires_at timestamptz not null default (now()+interval '15 minutes'),
 created_at timestamptz not null default now()
);
create table public.planner_flow_jobs (
 id uuid primary key default gen_random_uuid(),
 username text not null references public.planner_accounts(username) on delete cascade,
 receiver_id uuid not null references public.planner_flow_receivers(id) on delete cascade,
 grant_id uuid references public.planner_flow_link_grants(id) on delete cascade,
 kind text not null check(kind in ('import','input','read')),
 status text not null default 'queued' check(status in ('queued','delivered','completed','failed','expired')),
 request_cipher text,
 request_data jsonb,
 result jsonb,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '2 minutes'),
 finished_at timestamptz
);
create index planner_flow_jobs_claim on public.planner_flow_jobs(receiver_id,created_at) where status='queued';
create unique index planner_flow_import_once on public.planner_flow_jobs(grant_id) where kind='import';
alter table public.planner_flow_receivers enable row level security;
alter table public.planner_flow_link_grants enable row level security;
alter table public.planner_flow_jobs enable row level security;
revoke all on public.planner_flow_receivers,public.planner_flow_link_grants,public.planner_flow_jobs from anon,authenticated;
grant all on public.planner_flow_receivers,public.planner_flow_link_grants,public.planner_flow_jobs to service_role;
