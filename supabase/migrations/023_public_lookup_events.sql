-- Public lookup tracking for Platform Admin analytics.
--
-- Every public member lookup submitted with a valid format (state code +
-- 4-digit confirmation) is recorded here by the server (service role):
-- successful lookups carry member/membership/group references; failed ones
-- record the reason (not_found / invalid_confirmation / no_membership).
-- The Platform Admin Analytics view counts these events over trailing
-- windows (24h, 7d, 30d, 60d, 90d, 365d, all-time).
--
-- Apply via the Supabase Dashboard SQL Editor (the OpenCode Supabase MCP
-- connection is read-only and cannot run DDL).

create table public.public_lookup_events (
    id uuid primary key default gen_random_uuid(),
    member_id uuid references public.members(id) on delete set null,
    membership_id uuid references public.memberships(id) on delete set null,
    cds_group_id uuid references public.cds_groups(id) on delete set null,
    state_code text,
    lookup_success boolean not null,
    failure_reason text,
    created_at timestamptz not null default now()
);

create index idx_public_lookup_events_created_at
    on public.public_lookup_events (created_at desc);

create index idx_public_lookup_events_group_created
    on public.public_lookup_events (cds_group_id, created_at desc);

alter table public.public_lookup_events enable row level security;

-- No anon/authenticated policies: the server accesses this table with the
-- service-role key (which bypasses RLS), and the Platform Analytics API is
-- Platform-Admin-only. Rows are therefore not directly readable via PostgREST
-- by regular clients.
comment on table public.public_lookup_events is
    'One row per public member lookup attempt (valid-format submissions); drives Platform Admin lookup analytics.';
