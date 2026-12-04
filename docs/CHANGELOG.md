# Changelog

## [Unreleased] — 2026-12-04

### Added

- **Migrations Captured:** Downloaded and extracted SQL migrations `001`–`007` into `supabase/migrations/`.
- **Project Audit & Docs:** Created `docs/PROJECT_AUDIT.md`, full technical documentation suite in `docs/`, and updated `README.md`.
- **Backend Endpoints:**
  - `GET /api/auth/groups` for authenticated group/role discovery.
  - `GET /api/groups/:groupId/dues` and `GET /api/groups/:groupId/dues/:dueId` (using `get_custom_dues_summary` RPC).
  - `GET /api/groups/:groupId/members/:membershipId` and `PATCH /api/groups/:groupId/members/:membershipId`.
  - `GET /api/groups/:groupId/payments` and `GET /api/groups/:groupId/analytics/dashboard`.
  - `GET /api/groups/:groupId/monthly-dues/config`, `POST .../rate`, `POST .../generate`.
  - `GET/POST /api/groups/:groupId/leadership`, `PATCH .../end`, `GET/POST /api/groups/:groupId/admins`, `PATCH .../revoke`, `GET /api/groups/:groupId/audit-logs`.
  - `POST /api/groups/:groupId/payments/ai-parse` and `POST .../ai-execute` with Gemini/Groq/Cloudflare provider abstraction and mandatory admin approval.
- **Frontend (`apps/client`):** Built complete responsive Vite + Tailwind CSS v4 application covering Public Lookup, Admin Login, Dashboard, Members, Monthly Dues, Custom Dues, Payments, Reports, Leadership & Admin, and AI Bulk Payments.
- **Tests (`apps/server/tests/`):** Added 13 automated unit, integration, financial edge-case, and security tests using `node --test`.

### Fixed

- Added centralized Express error handler, `trust proxy`, and configurable `CORS_ORIGIN` in `apps/server/src/server.js`.
- Fixed `amount_waived` omission and `.maybeSingle()` multi-membership risk in `paymentService.js`.
- Fixed `amount_waived` and `'waived'` status classification in `monthlyDuesAnalyticsService.js`.
- Deduplicated `toKobo`/`fromKobo` into `apps/server/src/utils/money.js`.
