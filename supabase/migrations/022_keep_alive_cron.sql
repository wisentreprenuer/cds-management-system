-- Keep-alive cron: prevent automatic pausing of the free-tier project.
--
-- Supabase pauses free-plan projects after ~1 week without sufficient user
-- database activity. This job runs every 5 days at 12:00 UTC (days 1, 6, 11,
-- 16, 21, 26, 31 of each month -- the gap never exceeds 5 days) and performs
-- a real user-style query against a small table, registering database
-- activity well inside the 7-day window.
--
-- Idempotent: cron.schedule upserts by job name, so re-running this file is
-- safe. pg_cron 1.6.4 is already installed on this project; the extension
-- statement is a no-op guard for fresh environments.
--
-- NOTE: apply via the Supabase Dashboard SQL Editor (project znqjogkiyiahbbnzybln).
-- The OpenCode Supabase MCP connection is read-only and cannot run this.

create extension if not exists pg_cron;

select cron.schedule(
    'keep-alive-every-5-days',
    '0 12 */5 * *',
    'SELECT count(*) FROM public.cds_groups;'
);
