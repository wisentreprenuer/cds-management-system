# Project Audit — CDS Dues Management System

**Audit Date:** 2026-12-04  
**Phase:** Phase 1 — Project Discovery  
**Repository:** `cds-management-system` (`apps/client`, `apps/server`, `docs`)

---

## 1. Executive Summary

The **CDS Dues Management System** has a solid backend foundation for core operations (geography, member registration & relocation, payment recording & allocation, member financial summary, monthly dues analytics, custom due creation, and public member lookup) built on **Node.js + Express 5 (ES Modules)** and **Supabase (PostgreSQL + Auth)**.

However, the project is **not yet feature-complete, test-complete, or production-ready**:

- **Database migrations (`001`–`007`) are not stored in the repository**, so schema/RPC definitions cannot be audited or version-controlled locally without exporting them from Supabase.
- **Several backend modules are missing**, including custom dues retrieval (`get_custom_dues_summary`), member updates, group payment history, dashboard summary, leadership & admin succession management, audit log viewing, monthly dues configuration, and AI-assisted bulk payment recording.
- **A few concrete bugs exist in implemented backend code**, notably missing `amount_waived` handling in `paymentService.js` and `monthlyDuesAnalyticsService.js`, `.maybeSingle()` risk on `memberships` in `paymentService.js`, and no centralized Express error-handling middleware in `server.js`.
- **The frontend (`apps/client`) is only a Vite + Tailwind CSS v4 starter** (`6` lines in `main.js`) with no UI pages, auth flow, or API client yet.
- **No automated tests or technical documentation exist yet.**

---

## 2. Repository Inventory

### Root

- `package.json` — Monorepo root with `prettier` devDependency and `format` / `format:check` scripts.
- `.prettierrc`, `.prettierignore`, `.gitignore`, `README.md`.

### Backend (`apps/server`)

- **Dependencies:** `express` (`^5.3.0`), `@supabase/supabase-js` (`^2.120.0`), `cors` (`^2.8.6`), `dotenv` (`^18.0.10`), `express-rate-limit` (`^8.7.5`), `nodemon` (`^3.1.14`).
- **Config & Utils:**
  - `src/config/supabase.js` — Initializes Supabase client with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
  - `src/utils/money.js` — `BigInt`-based `toKobo` and `fromKobo` helpers.
- **Middleware:**
  - `src/middleware/authenticateUser.js` — Verifies Bearer JWT via `supabase.auth.getUser(token)`.
  - `src/middleware/authorizeGroupRole.js` — Verifies `profiles` -> active `memberships` in `groupId` -> active `cds_group_admins` role (`revoked_at IS NULL`).
  - `src/middleware/publicRateLimiter.js` — `express-rate-limit` (30 requests / 15 minutes per IP).
- **Routes, Controllers, Services:**
  - `geographyRoutes.js` / `geographyController.js` / `geographyService.js`
  - `memberRoutes.js` / `memberController.js` / `memberQueryController.js` / `memberService.js` / `memberQueryService.js`
  - `paymentRoutes.js` / `paymentController.js` / `paymentAllocationController.js` / `paymentQueryController.js` / `monthlyDuesAnalyticsController.js` / `paymentService.js` / `paymentAllocationService.js` / `paymentQueryService.js` / `monthlyDuesAnalyticsService.js`
  - `customDueRoutes.js` / `customDueController.js` / `customDueService.js`
  - `publicMemberRoutes.js` / `publicMemberLookupController.js` / `publicMemberLookupService.js`
- **Scripts & Data:**
  - `data/nigeria-all-lga.json`
  - `scripts/seedNigerianLgas.js` — Batch upserts 774 LGAs into `lgas`.

### Frontend (`apps/client`)

- **Dependencies:** `vite` (`^8.4.0`), `tailwindcss` (`^4.3.5`), `@tailwindcss/vite` (`^4.3.5`).
- **Files:** `index.html`, `vite.config.js`, `src/main.js` (fetches `/api` and logs to console), `src/style.css` (`@import 'tailwindcss';`).

---

## 3. Feature Status Matrix

### 3.1 Existing / Implemented Features

| Feature                   | Endpoint(s)                                                                                                  | Status                | Notes                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------- | ----------------------------------------------------------------------- |
| Health & Auth Check       | `GET /api`, `GET /health`, `GET /health/database`, `GET /api/auth/me`, `GET /api/groups/:groupId/admin-test` | Implemented           | Defined directly in `src/server.js`.                                    |
| Geography Lookup          | `GET /api/geography/states`, `.../states/:stateId/lgas`, `.../lgas/:lgaId/groups`                            | Implemented           | Public read endpoints.                                                  |
| Member Registration       | `POST /api/groups/:groupId/members`                                                                          | Implemented           | Calls `register_cds_member` RPC; `owner`, `admin`.                      |
| Member Listing & Search   | `GET /api/groups/:groupId/members`                                                                           | Implemented           | Paginated, status filter, escaped `ilike` search.                       |
| Member Relocation         | `PATCH /api/groups/:groupId/members/:membershipId/relocate`                                                  | Implemented           | Calls `mark_membership_relocated` RPC; `owner`, `admin`.                |
| Record Payment            | `POST /api/groups/:groupId/payments`                                                                         | Implemented (has bug) | Calls `record_cds_payment` RPC; see bugs below.                         |
| Allocate Unapplied Credit | `POST /api/groups/:groupId/payments/:paymentId/allocations`                                                  | Implemented           | Calls `allocate_payment_credit` RPC.                                    |
| Member Financial Summary  | `GET /api/groups/:groupId/members/:stateCode/financial-summary`                                              | Implemented           | Returns obligations, waivers, payments, unapplied credit.               |
| Monthly Dues Analytics    | `GET /api/groups/:groupId/analytics/monthly-dues`                                                            | Implemented (has bug) | Returns financials & compliance; ignores `amount_waived`.               |
| Create Custom Due         | `POST /api/groups/:groupId/dues`                                                                             | Implemented           | Calls `create_custom_due` RPC (`owner`, `admin`).                       |
| Public Member Lookup      | `POST /api/members/lookup`                                                                                   | Implemented           | Rate-limited (30 / 15 min), verifies last 4 digits of `call_up_number`. |

### 3.2 Incomplete Features

- **Custom Dues Retrieval & Management:** `get_custom_dues_summary` SQL function exists in Supabase (migration `007`) and needs testing, plus backend service/controller/route (`GET /api/groups/:groupId/dues`) and individual due obligation details.
- **Error Handling & CORS:** `server.js` lacks centralized error-handling middleware and configurable CORS origins.
- **Frontend Application:** Only Vite + Tailwind v4 boilerplate exists; no UI views, routing, auth session management, or API client.

### 3.3 Missing Features

1. **User's Authorized Groups Endpoint:** `GET /api/auth/groups` (or `GET /api/groups`) for the frontend to discover which CDS group(s) and role(s) the signed-in admin holds.
2. **Member Update & Detail Endpoints:** Editing permitted member fields (e.g., phone number, full name, passing-out date) and viewing full member details/history.
3. **Monthly Dues Configuration & Generation:** Viewing/updating `due_amount_history` and triggering/viewing `monthly_obligation_generation_runs`.
4. **Group Payment History & Unapplied Credit Listing:** `GET /api/groups/:groupId/payments` with pagination and filters.
5. **Dashboard Summary & Reports:** Group-level KPIs (active members, expected/collected/outstanding totals, recent payments, delinquent members).
6. **Leadership & Administrative Succession:** Managing data-driven leadership positions, `leadership_assignments`, and `cds_group_admins` (grant/revoke roles, succession history).
7. **Audit Log Retrieval & Coverage:** `GET /api/groups/:groupId/audit-logs` and ensuring all sensitive mutations log to `audit_logs`.
8. **AI-Assisted Bulk Payment Recording:** Provider abstraction (Gemini initial, Groq/Cloudflare Workers AI compatible), parse + validate + preview endpoint, and explicit-approval execution endpoint.
9. **Database Migrations in Repo:** Versioned SQL files (`001`–`007+`) in `supabase/migrations/` (or `apps/server/migrations/`).
10. **Automated Test Suite:** Unit, integration, security, and financial edge-case tests.
11. **Technical Documentation:** All 11 required docs in `docs/` + root `README.md`.

---

## 4. Critical Bugs & Code Quality Issues Found

1. **No centralized Express error handler (`apps/server/src/server.js`)**
   - Several controllers (`customDueController`, `geographyController`, `memberController`, `memberQueryController`, `publicMemberLookupController`) call `next(error)`, but `server.js` has no `(err, req, res, next)` middleware. Unhandled errors fall through to Express's default handler instead of returning `{ status: 'error', message: '...' }` without leaking stack traces.
2. **`amount_waived` omitted in `paymentService.js` (lines 120, 145)**
   - `payment_obligations` query selects `id, membership_id, amount_due` without `amount_waived`, and computes `outstandingKobo = amount_due - alreadyPaidKobo`. Waived or partially waived obligations appear to have a higher outstanding balance than they actually do.
3. **`.maybeSingle()` on `memberships` in `paymentService.js` (lines 71–76)**
   - Queries `.eq('member_id', member.id).eq('cds_group_id', groupId).maybeSingle()` without filtering `status = 'active'` or limiting to 1 row. If a member has more than one historical membership in the same group, PostgREST will throw a multiple-rows error.
4. **`amount_waived` omitted in `monthlyDuesAnalyticsService.js` (lines 38–135)**
   - Does not select `amount_waived`, does not subtract `amount_waived` from expected/outstanding balances, and counts fully waived obligations (e.g., executive exemptions or relocated members) as `unpaid`.
5. **Duplicated `toKobo` / `fromKobo` helpers**
   - `paymentService.js` and `paymentAllocationService.js` duplicate `toKobo` and `fromKobo` instead of importing from `src/utils/money.js`.
6. **Missing `trust proxy` configuration (`apps/server/src/server.js`)**
   - `publicRateLimiter` relies on `req.ip`. Behind a reverse proxy (Cloudflare, Render, Railway, Nginx), `app.set('trust proxy', 1)` is needed so users do not share the proxy's IP rate-limit bucket.

---

## 5. Security Concerns

1. **Service-Role Key Bypasses RLS:** `apps/server/src/config/supabase.js` uses `SUPABASE_SERVICE_ROLE_KEY`, which bypasses PostgreSQL RLS. Every privileged Express route MUST enforce `authenticateUser` + `authorizeGroupRole(...)` and validate that target `membershipId`, `paymentId`, `obligationId`, and `dueId` belong to `req.params.groupId`.
2. **Error & Stack Trace Leakage:** Without a centralized error handler and `NODE_ENV === 'production'` gating, raw database/PostgREST errors could be returned to clients.
3. **CORS Wildcard:** `app.use(cors())` currently allows all origins; production should restrict `origin` via environment configuration.
4. **Public Lookup Enumeration & Rate Limiting:** `POST /api/members/lookup` returns distinct 404 messages (`Corp Member not found.` vs `Invalid Call-up Number confirmation.`), which reveals whether a `stateCode` exists. Consider a generic error message for failed confirmation while keeping the 30 req / 15 min rate limit.
5. **AI Bulk Payment Boundary:** Any upcoming LLM integration must treat LLM output strictly as untrusted JSON, validate all State Codes and obligations against the authorized `groupId` in the backend, and require explicit admin approval before executing `record_cds_payment`.
6. **Missing Schema/RPC Audit in Repo:** Because migrations `001`–`007` are not in the repo, `SECURITY DEFINER` `search_path` settings, `REVOKE/GRANT` privileges, and RLS policies cannot yet be verified from source control.

---

## 6. Prioritized Implementation Roadmap

### Phase 2 — Database & Backend Completion

1. **Export/capture existing migrations (`001`–`007`)** or confirm schema/RPCs, and test `get_custom_dues_summary` via Supabase RPC.
2. **Fix critical backend bugs:**
   - Add centralized error handler, `trust proxy`, and configurable CORS in `server.js`.
   - Fix `amount_waived` and `.maybeSingle()` in `paymentService.js`.
   - Fix `amount_waived` / `'waived'` status handling in `monthlyDuesAnalyticsService.js`.
   - Deduplicate `toKobo`/`fromKobo` to use `src/utils/money.js`.
3. **Complete Custom Dues Retrieval:**
   - `GET /api/groups/:groupId/dues` (using `get_custom_dues_summary`).
   - `GET /api/groups/:groupId/dues/:dueId` (custom due details & member obligations).
4. **Complete Core Group & Member Endpoints:**
   - `GET /api/auth/groups` (list groups & roles for authenticated user).
   - `GET /api/groups/:groupId/members/:membershipId` & `PATCH /api/groups/:groupId/members/:membershipId` (update permitted member info + audit log).
   - `GET /api/groups/:groupId/payments` (paginated group payment history + unapplied credit).
   - `GET /api/groups/:groupId/analytics/dashboard` (group dashboard KPIs).
5. **Complete Monthly Dues Config, Leadership & Admin Succession, Audit Logs:**
   - Monthly dues amount config (`due_amount_history`) & generation runs.
   - Leadership positions & `leadership_assignments` CRUD.
   - `cds_group_admins` management (grant/revoke roles, succession history, audit logging).
   - `GET /api/groups/:groupId/audit-logs`.
6. **Implement AI-Assisted Bulk Payment Recording:**
   - Provider abstraction (`Gemini` primary, extensible to `Groq` / `Cloudflare Workers AI`).
   - `POST /api/groups/:groupId/payments/ai-parse` (parse + DB validation + preview).
   - `POST /api/groups/:groupId/payments/ai-execute` (atomic execution after admin approval).

### Phase 3 & 4 — Frontend Completion & Integration

1. Build centralized API client (`apps/client/src/api/`) and Supabase Auth session manager (`apps/client/src/auth/`).
2. Build responsive Tailwind CSS v4 shell (sidebar/nav, group selector, role-aware navigation, loading/error/toast states).
3. Implement all 10 required views:
   - Public Member Lookup (`/lookup`)
   - Admin Login (`/login`)
   - Dashboard
   - Member Management (list, search, register, details, edit, relocate)
   - Monthly Dues Overview
   - Custom Dues (create, assign all/selected, summary, member obligations)
   - Payment Management (record, allocate, unapplied credit, history)
   - Reports & Analytics
   - Leadership & Administration (positions, assignments, admin roles, audit logs)
   - AI Bulk Payment Tool (paste -> parse -> preview -> approve -> execute)

### Phase 5 — Testing & Security Verification

1. Set up Node's built-in test runner (`node --test`) in `apps/server`.
2. Write **unit tests** (money utilities, validation, date/exemption/waiver/credit logic).
3. Write **integration & financial edge-case tests** (against test group `11111111-1111-1111-1111-111111111111` using dedicated test records + cleanup, preserving `TEST001` and `TEST008`).
4. Write **security tests** (cross-group isolation, unauthenticated access, role restrictions, amount manipulation, public lookup data minimization).

### Phase 6 & 7 — Documentation & Final Report

1. Write all required documentation in `docs/` (`SYSTEM_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_DOCUMENTATION.md`, `BUSINESS_RULES.md`, `SECURITY.md`, `DEVELOPMENT_GUIDE.md`, `DEPLOYMENT_GUIDE.md` including Cloudflare Pages + backend hosting compatibility, `TESTING.md`, `CHANGELOG.md`, `CONTRIBUTING.md`) and update root `README.md`.
2. Produce `docs/FINAL_PROJECT_REPORT.md` with honest readiness assessment.
