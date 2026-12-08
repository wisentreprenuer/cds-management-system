# Solution to Sign-In Delay

## Symptom

Sign-in / login takes approximately **5–10 seconds** before the dashboard appears.

---

## What happens when someone signs in

```
Click "Sign In"
  → supabase.auth.signInWithPassword()            [1 Supabase Auth round trip]
  → refreshAdminContext()
      → GET /api/auth/groups                      [4 sequential round trips]
          → authenticateUser → auth.getUser(token)
          → ensureProfile (DB)
          → memberships + nested lga/state (DB)
          → cds_group_admins (DB)
  → notify() → renderApp() (hash still #/login, so it flips to #/dashboard)
  → GET /api/groups/:id/analytics/dashboard       [8+ more round trips]
      → authenticateUser → auth.getUser(token)
      → authorizeGroupRole: profile → membership → admin role (3 sequential DB)
      → Promise.all(active count, monthly analytics, all obligations, payments)
          → monthly analytics: obligations → allocations (sequential)
          → allocations for ALL historical obligations `.in(...)`
          → O(n²) nested `.filter()` over obligations × allocations in JS
```

So a single sign-in is roughly **10–15 sequential network round trips to Supabase**, plus very possibly the same `/auth/groups` work being done **twice**.

---

## The likely culprits, in order of impact

### 1. Duplicate context load + auth-lock contention (biggest suspect)

- `signIn()` calls `refreshAdminContext()` (`session.js:151`), and the `onAuthStateChange` `SIGNED_IN` listener calls it *again* (`session.js:128-130`).
- Worse, that listener is an **async callback that awaits an API call**, and the API client calls `supabase.auth.getSession()` (`api/client.js:63-65`). Supabase-js serializes auth calls with a navigator lock; calling `getSession()` inside the auth callback can block until the lock times out. The 5s lock-acquire timeout is a strong match for "5–10 seconds". This is a well-known supabase-js pattern issue.
- `subscribeAuth(renderApp)` (`main.js:793`) means every `notify()` also re-renders the route, so duplicate notifications can trigger duplicate dashboard fetches (deduped only if they overlap inside the 60s cache window).

### 2. Per-request `auth.getUser(token)` on the server

Every API call makes a fresh network call to Supabase Auth (`authenticateUser.js:16`) just to validate the JWT. That's ~150–400ms × 2 calls before the dashboard data even starts.

### 3. `authorizeGroupRole` does 3 sequential DB queries

`authorizeGroupRole.js:9-58` — profile, then membership, then admin role. These could be one joined query.

### 4. Dashboard query is heavy

`getGroupDashboardSummary` (`monthlyDuesAnalyticsService.js:210`) loads **every obligation the group has ever had**, then all matching allocations, then loops obligations × allocations in JS (`:295-309`). For a real group this grows superlinearly. This is what delays the dashboard after auth completes.

### 5. Cold start / region mismatch (infra)

If the Express host spins down (free tier) that's 20–50s, so probably not your 5–10s. But if the backend and Supabase are in different regions, every one of those 10–15 round trips pays 100–300ms extra.

---

## How to fix it (priority order)

### Phase 1 — quick wins, no schema changes

1. In `session.js`, stop awaiting inside `onAuthStateChange`; defer it:

   ```js
   setTimeout(() => { void refreshAdminContext().then(notify); }, 0);
   ```

   This releases the auth lock immediately and removes the 5s stall.

2. Add an in-flight/dedup guard to `refreshAdminContext`, and skip if the same user's context is already loaded. Remove the duplicate call from one side (either `signIn` or the listener).

3. Don't re-render on every `notify` unnecessarily; only re-render when the auth identity/group actually changes.

4. Add timing middleware on the server (log `method route total ms` and each service call) to confirm where the seconds actually go before/after.

### Phase 2 — cut round trips

5. Replace `auth.getUser(token)` per request with local JWT verification (`getClaims()` / cached JWKS) or a short TTL token→user cache.

6. Collapse `authorizeGroupRole`'s 3 queries into one join query (profiles → memberships → cds_group_admins) or an RPC.

7. Merge `/auth/groups` queries where possible (memberships with embedded admins) and consider returning context together with the first dashboard call.

### Phase 3 — dashboard performance

8. Replace the full-history obligation/allocations scan with a SQL aggregate RPC (sum due/waived/paid per membership), or at minimum use a `Map` instead of nested `.filter()`.

9. Load dashboard KPIs and the recent-payments table in parallel with the shell so the page paints instead of blocking on all queries.

### Phase 4 — perceived speed

10. Render the app shell/dashboard skeleton immediately from cached group context while data hydrates, rather than awaiting everything before first paint.

My expectation: Phase 1 alone should remove most of the 5–10s (especially the lock/duplicate), and Phase 2 brings repeat loads down to roughly the cost of one or two round trips.
