# AI Handoff Prompt — Sign-In Performance Caveats

You are working on the CDS Management System at:
`C:\Users\hp\Coding\Fullstack Apps\cds-management-system`

Baseline: branch `master` at `0eb8d48` (in sync with origin). Stack: Vanilla JS + Vite + Tailwind v4 (`apps/client`), Node.js + Express 5 ESM (`apps/server`), Supabase PostgreSQL + Auth (`supabase/migrations`). Read `HANDOFF.md` and `docs/solution-to-signin-delay-2.md` first, then inspect the files named below before changing anything.

Your job is to close the small remaining caveats from the sign-in performance work. Do NOT redo or refactor the already-completed optimizations. Keep changes minimal, focused, and consistent with existing patterns.

---

## Task 1 — Verify local JWT verification actually works locally

Files: `apps/server/src/middleware/authenticateUser.js`, `apps/server/src/config/supabase.js`.

- Determine whether the Supabase project uses asymmetric JWT signing keys (ECC/RSA) or legacy symmetric (HS256).
- If asymmetric: confirm `supabase.auth.getClaims(token)` verifies locally and the `getUser` fallback is only hit on failure. Keep behavior unchanged.
- If symmetric: document that `getClaims` may still perform network work, and report options (do NOT rotate signing keys or change Supabase Auth settings without explicit owner approval).
- Add a concise operational note to `docs/solution-to-signin-delay-2.md` (or a new short doc) describing the current mode and what to change if latency regresses.
- Acceptance: unauthenticated requests still return 401; expired/invalid tokens still return 401; `npm test` in `apps/server` passes.

## Task 2 — Optimize the dashboard RPC

Files: `supabase/migrations/013_dashboard_summary_rpc.sql`, `apps/server/src/services/monthlyDuesAnalyticsService.js`.

- The `alloc_totals` CTE currently groups the entire `payment_allocations` table before joining to the group. Rewrite the function (as a new migration `014_optimize_dashboard_summary_rpc.sql`, do not edit 013 in place) so it filters by `p_group_id` first, then aggregates only that group's allocations.
- Keep the function name, argument, return columns, and numeric semantics identical so the Node service needs no change. Preserve the existing outstanding/net-due behavior and `members_with_outstanding_dues` counting.
- Keep it `STABLE`, non-SECURITY DEFINER, with a safe `search_path` if you use one.
- Apply the migration in Supabase SQL Editor (the Supabase MCP is not available). After applying, verify the RPC returns the same shape/values for a real group; compare before/after results for at least one group with payments and one with waivers. Capture `EXPLAIN (ANALYZE, BUFFERS)` before/after if practical and report whether the plan now filters by group.
- Acceptance: RPC exists and returns identical values for the sample group(s); no full-table allocation scan for the group; existing `/api/groups/:groupId/analytics/dashboard` response unchanged; `npm test` passes.

## Task 3 — Remove over-fetch in group authorization

File: `apps/server/src/middleware/authorizeGroupRole.js`.

- The single joined query currently fetches all of the user's memberships and admin rows, then filters in JS. Push the filters into PostgREST: restrict to the requested `groupId`, `status = 'active'`, and `revoked_at IS NULL`, while preserving the distinct 403 messages for "no membership" vs "no permission".
- Keep platform-admin passthrough behavior untouched.
- Acceptance: behavior unchanged for valid role, no membership, and revoked role; tests pass.

## Task 4 — Improve first-ever login paint

Files: `apps/client/src/auth/session.js`, `apps/client/src/main.js`.

- Reloads with a cached context already paint optimistically. For a first-ever login (no `cds_admin_context_cache`), render the app shell / dashboard skeleton immediately instead of blocking on `refreshAdminContext()`.
- Do not bypass authorization: route guards must still wait for real context before rendering authorized data. Show a loading/skeleton state, then swap in content.
- Acceptance: first login shows a shell/skeleton instantly and then the dashboard; no flash of the login page or "No authorized CDS groups" while context loads; cached reload behavior remains unchanged.

## Task 5 — Commit the handoff file

- `HANDOFF.md` is currently untracked. Add it to the repo and update it with the outcome of Tasks 1–4. Make focused commits (one per task or grouped logically). Do not push unless explicitly asked.

---

## Constraints

- Windows PowerShell 5.1: use `;` not `&&`/`||`.
- Preserve ESM, existing API response shapes, and BigInt kobo money handling (`apps/server/src/utils/money.js`).
- Do not touch unrelated features, UI, or migrations.
- For every modified server file run `node --check <file>`.
- Run `npm test` in `apps/server` and `npm run build` in `apps/client` at the end.
- Do not claim a migration is applied without verifying it against the live database.

## Deliverable

Report: what changed (files + rationale), the JWT signing mode found, before/after RPC results, EXPLAIN outcome, test/build results, any risks, and anything you deliberately left alone.
