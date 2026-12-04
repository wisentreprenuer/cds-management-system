# Security Architecture & Review

## 1. Authentication

- Administrators authenticate via **Supabase Auth** (`email` + `password`).
- The Express backend validates every protected request's `Authorization: Bearer <token>` via `supabase.auth.getUser(token)` (`apps/server/src/middleware/authenticateUser.js`).

## 2. Group-Level Authorization & Service-Role Key

- `apps/server/src/config/supabase.js` uses `SUPABASE_SERVICE_ROLE_KEY`, which **bypasses PostgreSQL RLS**.
- Therefore, the Express backend is the primary security boundary:
  - `authorizeGroupRole(...allowedRoles)` verifies `profiles.member_id` -> `active` membership in `req.params.groupId` -> non-revoked role in `cds_group_admins`.
  - Services validate that target `membershipId`, `dueId`, `assignmentId`, and `obligationId` belong to `groupId`.
  - `SUPABASE_SERVICE_ROLE_KEY` is never exposed to `apps/client`. The frontend uses only `VITE_SUPABASE_ANON_KEY`.

## 3. Database Security

- `SECURITY DEFINER` functions (`create_custom_due`, `get_custom_dues_summary`) use `SET search_path TO 'public', 'pg_temp'` and `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role;`.
- Parameterized Supabase queries and escaped `ilike` search patterns (`escapeSearchTerm`) prevent SQL/filter injection.

## 4. Public Lookup Security

- `POST /api/members/lookup` is protected by `publicRateLimiter` (`30` requests per `15` minutes per IP).
- `app.set('trust proxy', 1)` is enabled in `server.js` so reverse proxies (Cloudflare, Render, Nginx) forward the real client IP via `X-Forwarded-For`.
- **Shared IP Implication:** In campus/NYSC camps where many Corp Members share one NAT/Wi-Fi IP, 30 requests / 15 min could throttle legitimate concurrent lookups if traffic spikes; adjust `limit` in `publicRateLimiter.js` if needed.
- The response exposes only `fullName`, `stateCode`, `membershipStatus`, `joinedOn`, `leftOn`, and dues/totals—never `phone_number`, `call_up_number`, UUIDs, payment references, or notes.

## 5. AI Bulk Payment Security Boundaries

- The LLM provider receives only the pasted text (no member PII or DB credentials).
- The LLM **never** executes SQL or writes to the database.
- All parsed State Codes, group memberships, obligations, and balances are re-verified by the backend before previewing, and execution requires explicit administrator approval.

## 6. Known Security Limitations

- **Public Lookup Enumeration:** `publicMemberLookupController.js` currently returns distinct error messages for missing State Code vs wrong last-4 digits; unifying these to a single generic 404 message would further reduce enumeration.
- **In-Memory Rate Limiting:** `express-rate-limit` uses memory store by default; multi-instance horizontal scaling would require a shared Redis store.
- **Uninspected Pre-006 RPCs:** `register_cds_member`, `mark_membership_relocated`, `record_cds_payment`, and `allocate_payment_credit` were created in Supabase outside `001`–`007` and were not present in the local SQL files for `search_path` inspection.
