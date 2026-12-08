# Solution to Sign-In Delay — Part 2 (Remaining Issues)

**Status:** Phase 1–3 optimizations are implemented in commit `2fe14fe`. The main sign-in stall and worst round-trip counts are resolved. The items below are the parts that are **not fully fixed**.

---

## 1. Dashboard still scans all-history obligations + allocations

`getGroupDashboardSummary` (`apps/server/src/services/monthlyDuesAnalyticsService.js`) still loads **every obligation the group has ever had**, then all matching allocations via `.in(obligationIds)`.

- The aggregation loop was improved from O(n²) nested `.filter()` calls to O(n) `Map` lookups, but the data volume itself is still unbounded.
- For small groups this is fine; for large groups it can still add seconds to dashboard load right after sign-in.
- **Proper fix:** a SQL aggregate RPC that returns summed `due` / `waived` / `paid` per membership (and outstanding counts) directly from PostgreSQL.

## 2. First request per token still does a network `getUser`

The new token→user cache in `authenticateUser.js` only helps **subsequent** requests. The first request after login still calls `supabase.auth.getUser(token)` over the network.

- **Proper fix:** verify the JWT locally via `getClaims()` / cached JWKS, or treat the cache as a warm-up rather than relying on `getUser` for every cold token.

## 3. `/auth/groups` is still two sequential DB queries

`getAuthenticatedAdminContext` now embeds admins into the memberships query (down from four round trips), but it still does:

1. `ensureProfile` (profiles lookup)
2. `memberships` + embedded `cds_group_admins` lookup

These are sequential and could be collapsed into a single query/RPC.

## 4. Page reload with an existing session still blocks first paint

`initAuth()` still awaits `refreshAdminContext()` before setting `authState.initialized = true`. On a reload with a valid session, the app shows "Initializing session..." until `/auth/groups` returns — there is no optimistic shell or skeleton paint.

- **Proper fix (Phase 4):** render the app shell immediately from cached group context (e.g., `localStorage`) while the context refreshes in the background.

## 5. Minor edge cases introduced/left behind

- `signIn()` uses `refreshAdminContext({ force: true })`. In a narrow race where the deferred auth listener already completed its fetch, this can trigger a second `/auth/groups` call.
- The `lastRenderedKey` guard in `main.js` will not re-render if a member's **role** changes without the group ID, group count, or user changing. It does not affect login speed, but can leave a stale role in the UI until another navigation/reload.
- `authorizeGroupRole` now fetches all of a member's memberships and admin rows in one query and filters in JS. This is one round trip but over-fetches; fine for typical sizes.

---

## How to verify what remains

1. DevTools → Network on a fresh login: compare timings for `/api/auth/groups` and `/api/groups/:id/analytics/dashboard`.
2. Watch the server console for `[perf] ... ms` entries (requests ≥200ms).
3. If the dashboard endpoint is still slow on a large group, item 1 is the cause.
4. Hard-reload while signed in to confirm item 4 (blocked initial paint).

---

## Operational Note — JWT Signing Mode (Verified)

- **Signing Key:** Asymmetric ECC (`kty: "EC"`, `alg: "ES256"`) served from `/auth/v1/.well-known/jwks.json` (verified HTTP 200).
- **Behavior:** `supabase.auth.getClaims(token)` in `apps/server/src/middleware/authenticateUser.js` verifies access tokens locally against the cached JWKS without calling `auth.getUser(token)` over the network. The `getUser(token)` fallback only runs if `getClaims` errors.
- **If latency regresses:** Check server `[perf]` logs; if `getUser` fallback is firing, verify the Supabase project still publishes `ES256` keys at `/auth/v1/.well-known/jwks.json` and that `tokenUserCache` (60s TTL) is warm.
