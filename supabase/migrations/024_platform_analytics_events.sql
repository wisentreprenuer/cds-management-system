-- Platform analytics instrumentation (Phase 3 gaps).
--
-- 1) public_lookup_events gains latency, outcome and a hashed-IP column so
--    the Platform Admin Analytics view can show average lookup duration,
--    cleared-vs-owing results, and spot repeat/abusive sources without
--    storing raw IP addresses.
-- 2) platform_activity_events records events that previously left no trace:
--    lookup page views, malformed lookup submissions, rate-limit hits,
--    logins, AI Assist calls (with duration/outcome), HTTP 5xx errors and
--    slow requests. All writes are best-effort from the server (service
--    role); no client policies are granted.
--
-- Apply via the Supabase Dashboard SQL Editor (the OpenCode Supabase MCP
-- connection is read-only and cannot run DDL). Safe to run before or after
-- deploying the matching code: missing columns/table only lose analytics
-- rows (logged server-side), never break requests.

alter table public.public_lookup_events
    add column if not exists duration_ms integer,
    add column if not exists lookup_outcome text,
    add column if not exists ip_hash text;

create table public.platform_activity_events (
    id uuid primary key default gen_random_uuid(),
    event_type text not null,
    actor_id uuid,
    cds_group_id uuid references public.cds_groups(id) on delete set null,
    success boolean,
    failure_reason text,
    duration_ms integer,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index idx_platform_activity_events_created_at
    on public.platform_activity_events (created_at desc);

create index idx_platform_activity_events_type_created
    on public.platform_activity_events (event_type, created_at desc);

alter table public.platform_activity_events enable row level security;

-- No anon/authenticated policies on purpose: the server accesses this table
-- with the service-role key (which bypasses RLS) and the Platform Analytics
-- API is Platform-Admin-only.
comment on table public.platform_activity_events is
    'Platform analytics events: lookup funnel, logins, AI Assist calls, HTTP errors/slow requests; drives Platform Admin analytics.';
