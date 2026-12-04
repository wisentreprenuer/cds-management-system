# System Architecture

## 1. High-Level Architecture

The CDS Dues Management System follows a three-tier architecture separating presentation, business logic/authorization, and relational data storage.

```mermaid
flowchart LR
  Client["Frontend (Vite + Tailwind v4)"]
  SupaAuth["Supabase Auth"]
  API["Express 5 Backend (Node.js ESM)"]
  DB["Supabase PostgreSQL (Tables + RPCs)"]
  LLM["LLM Provider (Gemini / Groq / Cloudflare AI)"]

  Client -- "1. Sign in (Email/Password)" --> SupaAuth
  SupaAuth -- "2. JWT Access Token" --> Client
  Client -- "3. HTTPS + Bearer JWT" --> API
  API -- "4. Verify JWT" --> SupaAuth
  API -- "5. Service Role Queries & RPCs" --> DB
  API -- "6. Optional Text Parse Only" --> LLM
```

## 2. Frontend / Backend Communication

- In local development, Vite (`localhost:5173`) proxies `/api/*` and `/health*` to Express (`localhost:3000`).
- In production, the static frontend (`VITE_API_BASE_URL`) sends JSON requests directly to the deployed Express API over HTTPS.
- All authenticated requests attach `Authorization: Bearer <access_token>` from Supabase Auth.
- Public endpoints (`/api/members/lookup`, `/api/geography/*`) require no JWT.

## 3. Authentication & Authorization Flow

```mermaid
sequenceDiagram
  participant Admin as Administrator Browser
  participant Auth as Supabase Auth
  participant API as Express Middleware
  participant DB as PostgreSQL

  Admin->>Auth: signInWithPassword(email, password)
  Auth-->>Admin: Session + JWT
  Admin->>API: Request /api/groups/:groupId/... (Bearer JWT)
  API->>Auth: supabase.auth.getUser(token)
  Auth-->>API: Verified user (req.user.id)
  API->>DB: profiles -> active membership in :groupId -> cds_group_admins (revoked_at IS NULL)
  DB-->>API: Role (owner | admin | treasurer | payment_recorder | viewer)
  API-->>Admin: Execute controller or return 403 Forbidden
```

## 4. Financial Transaction Flow

- All currency validation in Node.js converts Naira strings/numbers into integer kobo (`BigInt`) via `apps/server/src/utils/money.js` to eliminate IEEE-754 floating-point drift.
- Multi-step financial mutations (`register_cds_member`, `mark_membership_relocated`, `record_cds_payment`, `allocate_payment_credit`, `create_custom_due`) execute inside PostgreSQL functions (`SECURITY DEFINER`) with row-level locks (`FOR UPDATE`) and trigger enforcement (`trg_validate_payment_allocation`).

## 5. AI-Assisted Bulk Payment Boundary

1. Admin pastes natural-language text in the frontend.
2. Backend (`aiProviderService.js`) sends **only the pasted text** (no phone numbers, UUIDs, or Call-up numbers) to the configured LLM provider.
3. LLM returns JSON `{ entries: [...] }`.
4. Backend (`aiBulkPaymentService.js`) validates every State Code, group membership, obligation, and outstanding balance against PostgreSQL and returns a read-only preview.
5. Admin reviews, checks/unchecks valid entries, and clicks **Approve & Execute**, which invokes `POST /api/groups/:groupId/payments/ai-execute` -> `recordPayment(...)`.

## 6. Deployment Architecture

- **Frontend:** Static bundle (`apps/client/dist`) deployed to **Cloudflare Pages**.
- **Backend:** Persistent Express 5 server (`apps/server`) deployed to a Node.js host (e.g., Render, Railway, Fly.io, or VPS) with `trust proxy` enabled behind Cloudflare DNS/proxy. _(See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for Cloudflare Workers compatibility notes.)_
- **Database & Auth:** Managed **Supabase** project.
