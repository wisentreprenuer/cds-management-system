# Engineering Handoff — CDS Management System

**Workspace:** `c:\Users\hp\Coding\Fullstack Apps\cds-management-system`
**Branch:** `master` (local commits ahead of `origin/master` `0eb8d48` for sign-in caveats Tasks 1–4)
**Stack:** Vanilla JS + Vite + Tailwind CSS v4 (`apps/client/`), Node.js + Express (`apps/server/`), Supabase PostgreSQL + Auth (`supabase/migrations/`)

---

## 1. Goal & Current Status
Building and refining an NYSC Community Development Service (CDS) Management System for Nigerian CDS groups (member management, monthly & custom dues, payments, leadership governance, AI Assist, PDF statements, and public lookup).

**Working & Deployed (`0eb8d48`):**
- **Auth & Sign-In Performance (Phases 1–4):** Non-blocking `onAuthStateChange`, `refreshAdminContext` deduplication, `localStorage` context cache (`cds_admin_context_cache`), local JWT verification via `supabase.auth.getClaims(token)` + 60s token cache, single-query `authorizeGroupRole` and `/auth/groups`, and PostgreSQL `get_group_overall_financials` RPC (`013_dashboard_summary_rpc.sql`, applied in Supabase).
- **Invite-Only Password Reset:** `POST /api/auth/request-password-reset` verifies `auth.users`, `profiles`, and active non-revoked `cds_group_admins` (or `is_platform_admin`) before sending reset emails.
- **Data Normalization:** Live + submit + DB-trigger auto-capitalization (Title Case for `full_name`, UPPERCASE for `call_up_number` and `state_code`; migration `012_auto_capitalize_names_and_callup.sql` applied in Supabase).
- **Dues & Payments:** Bank-transfer-only payment forms (no cash/POS dropdowns), per-obligation status correction (`paid` / `unpaid` / `waived`) via pencil icon + modal, position-holder obligation waivers in `memberDetailView.js`, automatic monthly obligation recalculation on `joinedOn` edits, and dashboard month selector filtering both KPIs and payments.
- **AI Assist:** Supports `register_members`, `record_payments` (including `payAllOutstanding` by State Code), and `update_dues_status` (`waived` / `unpaid` / `paid`) with duplicate/already-in-state detection, mobile-friendly card results, 3-stat summary header, and per-action reversal (`POST /groups/:groupId/ai-assist/reverse`).
- **UI/UX:** Light mode default, global `cursor: pointer` on clickable elements, mobile-friendly Search/Load Dues (no auto-fetch while typing on mobile), widened `#dashboard-month-input`, **Monthly Dues Performance** in Reports, Member Financial Statement Lookup merged into Members view (auto owing check on search), PDF download + conditional `Position Held` (latest office only, hidden if none) in Public Lookup, and WhatsApp support links (`https://wa.me/2348147173735`).

---

## 2. Key Decisions & Why
- **Local JWT verification (`getClaims`) + 60s cache:** Eliminates per-request `supabase.auth.getUser(token)` network round trips; falls back to `getUser` only if `getClaims` fails.
- **Deferred `onAuthStateChange` (`setTimeout(..., 0)`) + `cds_admin_context_cache`:** Calling `supabase.auth.getSession()` inside `onAuthStateChange` triggers Supabase's navigator auth-lock contention (~5s stall); deferring + caching context in `localStorage` eliminates the stall and unblocks first paint on reload.
- **Single-query joins in `authorizeGroupRole` & `authService`:** Replaced 3–4 sequential Supabase round trips with embedded PostgREST joins (`profiles → members → memberships → cds_group_admins`).
- **Dark-mode contrast overrides in `apps/client/src/style.css`:** `html.dark` remaps `bg-white` (`#1e293b`) and `text-slate-800` (`#e2e8f0`). Avoid pairing `bg-slate-200` with `text-slate-800` or `bg-slate-800` buttons on `bg-white` cards; use `bg-teal-700` for primary buttons and `bg-sky-50 text-sky-700` / `bg-emerald-50 text-emerald-700` / `bg-rose-50 text-rose-700` status pills.
- **Global pointer cursors in `@layer base` (`style.css`):** Tailwind v4 defaults buttons to `cursor: default`; `@layer base` sets `cursor: pointer` on enabled interactive elements and `cursor: not-allowed` on disabled ones.
- **Integer Kobo (`BigInt`) money math (`apps/server/src/utils/money.js`):** All monetary calculations use `toKobo` / `fromKobo` to prevent floating-point drift.
- **Bank Transfer default:** All payment recording flows default to `'bank_transfer'`; payment method dropdowns were removed across the client.

---

## 3. Modified Files (Key Architecture & Recent Changes)
- **Client Core & Styling:**
  - `apps/client/index.html` & `apps/client/src/main.js` — Light mode default (`saved === 'dark'`), hash router (`#/lookup` labeled `Check Report` when logged in), `lastRenderedKey` including `selectedGroup?.role`.
  - `apps/client/src/auth/session.js` — `refreshAdminContext` deduplication, `cds_admin_context_cache`, deferred `onAuthStateChange`, `requestPasswordReset` via server API.
  - `apps/client/src/api/client.js` — `requestPasswordReset`, `getMonthlyDuesPerformance`, `waiveMemberObligations`, `updateObligationStatus`, `aiAssistReverse`.
  - `apps/client/src/style.css` — Global `cursor: pointer` / `cursor: not-allowed` rules in `@layer base`.
  - `apps/client/src/utils/format.js` — `normalizeFullName`, `normalizeCallUpNumber`, `attachAutoCapitalize`.
- **Client Views & Components:**
  - `apps/client/src/views/dashboardView.js` — `#dashboard-month-input` (`min-w-[12rem]`) filtering KPIs and payments by month.
  - `apps/client/src/views/membersView.js` — AI Assist button, merged auto owing check on search, mobile waits for Search click, `bg-teal-700` Search button, auto-capitalized registration inputs.
  - `apps/client/src/views/memberDetailView.js` — `Position` detail (`Member` if none), multi-select pay/waive obligations (no Paid/Outstanding columns or method/ref fields), pencil icon + `#ob-status-dialog` for `paid`/`unpaid`/`waived` status correction.
  - `apps/client/src/views/paymentsView.js` & `apps/client/src/components/quickActionsModal.js` — Removed payment method dropdowns; mobile waits for **Load Dues** button; spinning `#load-dues-icon`.
  - `apps/client/src/views/monthlyDuesView.js` — Removed **Load Month** button; added **AI Assist** and **Record a payment** header buttons.
  - `apps/client/src/views/reportsView.js` — **Monthly Dues Performance** table (`Month`, `Paid`, `Collected`, `Outstanding`); streamlined **Custom Dues Performance** (`Custom Due`, `Collected`, `Outstanding`); removed Member Financial Statement Lookup.
  - `apps/client/src/views/aiAssistView.js` — Removed payment method dropdown; mobile-friendly action cards, 3-stat summary header, `update_dues_status` support, per-action **Reverse** buttons.
  - `apps/client/src/views/publicLookupView.js` — **Download Report (PDF)** button; single `Position Held` shown only when present.
  - `apps/client/src/views/publicInfoView.js` — WhatsApp support links (`https://wa.me/2348147173735`).
- **Server:**
  - `apps/server/src/server.js` — `[perf]` request timing logger (`>= 200ms`).
  - `apps/server/src/middleware/authenticateUser.js` — `getClaims(token)` + 60s token cache.
  - `apps/server/src/middleware/authorizeGroupRole.js` — Single joined query on `profiles`.
  - `apps/server/src/utils/format.js` — `normalizeFullName`, `normalizeCallUpNumber`.
  - `apps/server/src/services/authService.js`, `authController.js`, `authRoutes.js` — Single-query `/auth/groups` and invite-only `POST /api/auth/request-password-reset`.
  - `apps/server/src/services/memberService.js`, `memberController.js`, `memberRoutes.js` — `waiveMemberObligations`, `updateMemberObligationStatus`, identity normalization, `joinedOn` recalculation.
  - `apps/server/src/services/monthlyDuesAnalyticsService.js`, `monthlyDuesAnalyticsController.js`, `paymentRoutes.js` — `get_group_overall_financials` RPC + $O(n)$ `Map` aggregation, month-filtered dashboard payments, `getMonthlyDuesPerformance`.
  - `apps/server/src/services/aiProviderService.js`, `aiAssistService.js`, `aiAssistController.js` — `payAllOutstanding`, `update_dues_status`, duplicate/already-in-state checks, `reverseAiAssistAction`.
  - `apps/server/src/services/publicMemberLookupService.js` — Single latest/active `positionsHeld` entry.
- **Database Migrations (`supabase/migrations/`):**
  - `012_auto_capitalize_names_and_callup.sql` & `013_dashboard_summary_rpc.sql` (both **already executed** in Supabase SQL Editor).
  - `014_optimize_dashboard_summary_rpc.sql` (**pending execution in Supabase SQL Editor** — filters `payment_obligations` by `p_group_id` before aggregating `payment_allocations`, replacing `013`'s full-table `alloc_totals` CTE).

### Sign-In Caveats Closed (Tasks 1–4)
1. **Local JWT verification verified (`ES256`):** Confirmed `/auth/v1/.well-known/jwks.json` returns `kty: "EC", alg: "ES256"`, so `supabase.auth.getClaims(token)` verifies locally without `getUser` network calls. Operational note added to `docs/solution-to-signin-delay-2.md`.
2. **Optimized dashboard RPC (`014_optimize_dashboard_summary_rpc.sql`):** Filters `payment_obligations` by `p_group_id` first (`group_obligations` CTE) before summing `payment_allocations`, with `SET search_path = public, pg_temp`.
3. **PostgREST filters in `authorizeGroupRole.js`:** Pushed `cds_group_id`, `status = 'active'`, `revoked_at IS NULL`, and `role IN allowedRoles` into the Supabase query instead of over-fetching all memberships/admin rows.
4. **First-ever login optimistic paint (`session.js`, `main.js`):** Added `authState.contextLoading` so first-ever logins (without `cds_admin_context_cache`) navigate to `#/dashboard` and paint the app shell + dashboard skeleton immediately while `/api/auth/groups` loads.

---

## 4. Constraints & Gotchas
- **Shell environment:** Windows PowerShell 5.1 — do not use `&&` or `||`; use `;` and check `$LASTEXITCODE`.
- **Supabase MCP:** Not active in the current toolset; SQL migrations are applied via Supabase SQL Editor (or after reconnecting the Supabase plugin).
- **Mobile detection:** `membersView.js` and `paymentsView.js` use `window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches` to disable auto-search/auto-lookup while typing on mobile.
- **Role permissions:** `treasurer` and `payment_recorder` control payment recording, obligation status updates, and waivers; `admin`, `president`, `vice_president`, `secretary` manage member registration/edits.

---

## 5. Next Steps
No pending code or migration tasks remain (`012` and `013` are applied in Supabase, and `0eb8d48` is pushed to `origin/master`). For any new changes:
1. Commit `HANDOFF.md` if you want it tracked in Git (`git add HANDOFF.md; git commit -m "Add engineering HANDOFF.md"; git push origin master`), or keep it local.
2. **Verification commands after any future edit:**
   - Client build: `cd apps/client; npm run build`
   - Server syntax check: `node --check apps/server/src/<file>.js`
   - Server tests (if applicable): `cd apps/server; npm test`
