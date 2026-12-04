# Testing Guide

## 1. Test Commands

- **Backend tests (`apps/server`):**
  ```powershell
  cd apps/server
  npm test
  ```
  Runs `node --test tests/*.test.js`.
- **Frontend production build check (`apps/client`):**
  ```powershell
  cd apps/client
  npm run build
  ```

## 2. Test Data Policy

- Dedicated test group in Supabase: `11111111-1111-1111-1111-111111111111` (with members `TEST001`, `TEST008`, and test custom dues).
- Automated tests perform **read-only** queries or pre-RPC validation checks so existing test data is never modified or deleted.

## 3. Current Automated Coverage (`13/13` Passing)

- **Unit Tests (`tests/money.test.js`):** `toKobo` / `fromKobo` exact integer-kobo conversion, 2-decimal enforcement, rejection of negative/invalid inputs.
- **Financial Edge-Case Validation (`tests/financialEdgeCases.test.js`):** `recordPayment` rejection of zero, negative, duplicate obligation IDs, and over-allocation; `allocatePaymentCredit` rejection of zero/invalid amounts.
- **Security Tests (`tests/security.test.js`):** `authenticateUser` 401 on missing/invalid JWT; `authorizeGroupRole` 403 on unauthorized/non-member user; `publicMemberLookupService` unknown member handling.
- **Integration Tests (`tests/financialAndAnalytics.test.js`, `tests/aiBulkValidation.test.js`):**
  - `getCustomDuesSummary` (`007` RPC) and `getCustomDueDetails` totals consistency.
  - `getMonthlyDuesAnalytics` (waivers + compliance), `getGroupDashboardSummary`, `getMemberFinancialSummary`, `getGroupPayments`.
  - `getLeadershipAssignments`, `getGroupAdmins`, `getGroupAuditLogs`.
  - `findMemberForPublicLookup` confirmation rejection.
  - `validateAndPreviewBulkPayments` State Code & month validation without DB writes.

## 4. Known Untested / Manual Scenarios

- Live LLM provider calls (`GEMINI_API_KEY` / `GROQ_API_KEY` / `CLOUDFLARE_API_TOKEN`) require configured API keys.
- End-to-end browser UI flows with a live authenticated administrator session (`apps/client`) should be manually verified in the browser against `npm run dev` on both client and server.
- Mutating RPCs (`register_cds_member`, `mark_membership_relocated`, `record_cds_payment`, `allocate_payment_credit`) are validated at the service boundary; live write-path tests are omitted from automated CI to avoid mutating the shared test group.
