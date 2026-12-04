# API Documentation

Base URL (local dev): `http://localhost:3000`

All responses follow the standard envelope:

```json
{ "status": "success", "message": "...", "data": {} }
```

Errors return:

```json
{ "status": "error", "message": "..." }
```

---

## 1. Health & Auth Context

| Method | Endpoint           | Auth       | Roles | Purpose                                         |
| ------ | ------------------ | ---------- | ----- | ----------------------------------------------- |
| `GET`  | `/api`             | Public     | —     | API status check                                |
| `GET`  | `/health`          | Public     | —     | Server health check                             |
| `GET`  | `/health/database` | Public     | —     | Supabase DB connectivity check                  |
| `GET`  | `/api/auth/me`     | Bearer JWT | Any   | Current Supabase user ID & email                |
| `GET`  | `/api/auth/groups` | Bearer JWT | Any   | User profile & authorized CDS groups with roles |

## 2. Geography (Public)

| Method | Endpoint                              | Purpose                     |
| ------ | ------------------------------------- | --------------------------- |
| `GET`  | `/api/geography/states`               | List all 37 Nigerian states |
| `GET`  | `/api/geography/states/:stateId/lgas` | List LGAs for a state       |
| `GET`  | `/api/geography/lgas/:lgaId/groups`   | List CDS groups in an LGA   |

## 3. Public Member Lookup

### `POST /api/members/lookup`

- **Auth:** Public (Rate limited: **30 requests / 15 minutes per IP**)
- **Body:** Provide `stateCode` and `lastFourDigits` (`^\d{4}$`) of the member's Call-up Number.

```json
{
  "stateCode": "TEST001",
  "lastFourDigits": "1234"
}
```

- **200 Response:** Returns `{ member: { fullName, stateCode, membershipStatus, joinedOn, leftOn }, dues: [...], totals: { amountDue, amountPaid, amountWaived, outstandingBalance } }`. Never exposes phone numbers, UUIDs, references, or notes.
- **400 / 404 / 429:** Validation error, member/confirmation mismatch, or rate limit exceeded.

## 4. Members

| Method  | Endpoint                                              | Auth       | Allowed Roles                                               |
| ------- | ----------------------------------------------------- | ---------- | ----------------------------------------------------------- |
| `POST`  | `/api/groups/:groupId/members`                        | Bearer JWT | `owner`, `admin`                                            |
| `GET`   | `/api/groups/:groupId/members`                        | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder`, `viewer` |
| `GET`   | `/api/groups/:groupId/members/:membershipId`          | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder`, `viewer` |
| `PATCH` | `/api/groups/:groupId/members/:membershipId`          | Bearer JWT | `owner`, `admin`                                            |
| `PATCH` | `/api/groups/:groupId/members/:membershipId/relocate` | Bearer JWT | `owner`, `admin`                                            |

- **`POST /api/groups/:groupId/members` Body:** `{ stateCode, callUpNumber, registrationNumber?, fullName, phoneNumber, joinedOn, serviceEndDate }`
- **`GET /api/groups/:groupId/members` Query:** `page` (default 1), `limit` (1–100, default 20), `status` (`active|inactive|completed|withdrawn|relocated`), `search`
- **`PATCH /api/groups/:groupId/members/:membershipId` Body:** Any of `{ fullName, phoneNumber, serviceEndDate }`
- **`PATCH .../relocate` Body:** `{ relocationDate: "YYYY-MM-DD" }`

## 5. Monthly Dues & Analytics

| Method | Endpoint                                      | Auth       | Allowed Roles    |
| ------ | --------------------------------------------- | ---------- | ---------------- |
| `GET`  | `/api/groups/:groupId/analytics/dashboard`    | Bearer JWT | All 5 roles      |
| `GET`  | `/api/groups/:groupId/analytics/monthly-dues` | Bearer JWT | All 5 roles      |
| `GET`  | `/api/groups/:groupId/monthly-dues/config`    | Bearer JWT | All 5 roles      |
| `POST` | `/api/groups/:groupId/monthly-dues/rate`      | Bearer JWT | `owner`, `admin` |
| `POST` | `/api/groups/:groupId/monthly-dues/generate`  | Bearer JWT | `owner`, `admin` |

- **`GET .../analytics/monthly-dues` Query:** `month=YYYY-MM` (required), `status` (`paid|partially_paid|unpaid|waived`), `page`, `limit`
- **`POST .../monthly-dues/rate` Body:** `{ amount: 1000, effectiveMonth: "2026-04" }`
- **`POST .../monthly-dues/generate` Body:** `{ month: "2026-04" }`

## 6. Custom Dues

| Method | Endpoint                           | Auth       | Allowed Roles    |
| ------ | ---------------------------------- | ---------- | ---------------- |
| `POST` | `/api/groups/:groupId/dues`        | Bearer JWT | `owner`, `admin` |
| `GET`  | `/api/groups/:groupId/dues`        | Bearer JWT | All 5 roles      |
| `GET`  | `/api/groups/:groupId/dues/:dueId` | Bearer JWT | All 5 roles      |

- **`POST /api/groups/:groupId/dues` Body:** `{ name, description?, amount, dueDate?, membershipIds? }` (omitting `membershipIds` assigns to all active members in the group).

## 7. Payments, Allocations & AI Bulk Recording

| Method | Endpoint                                                    | Auth       | Allowed Roles                                     |
| ------ | ----------------------------------------------------------- | ---------- | ------------------------------------------------- |
| `GET`  | `/api/groups/:groupId/payments`                             | Bearer JWT | All 5 roles                                       |
| `POST` | `/api/groups/:groupId/payments`                             | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder` |
| `POST` | `/api/groups/:groupId/payments/:paymentId/allocations`      | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder` |
| `GET`  | `/api/groups/:groupId/members/:stateCode/financial-summary` | Bearer JWT | All 5 roles                                       |
| `POST` | `/api/groups/:groupId/payments/ai-parse`                    | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder` |
| `POST` | `/api/groups/:groupId/payments/ai-execute`                  | Bearer JWT | `owner`, `admin`, `treasurer`, `payment_recorder` |

- **`POST .../payments` Body:** `{ stateCode, amountReceived, paymentMethod?, reference?, notes?, allocations?: [{ obligationId, amount }] }`
- **`POST .../allocations` Body:** `{ obligationId, amount }`
- **`POST .../ai-parse` Body:** `{ text, provider?: "gemini"|"groq"|"cloudflare", paymentMethod? }`
- **`POST .../ai-execute` Body:** `{ items: [{ stateCode, amountReceived, paymentMethod, reference?, notes?, allocations: [{ obligationId, amount }] }] }`

## 8. Leadership, Administrative Succession & Audit Logs

| Method  | Endpoint                                            | Auth       | Allowed Roles                                         |
| ------- | --------------------------------------------------- | ---------- | ----------------------------------------------------- |
| `GET`   | `/api/groups/:groupId/leadership`                   | Bearer JWT | All 5 roles                                           |
| `POST`  | `/api/groups/:groupId/leadership`                   | Bearer JWT | `owner`, `admin`                                      |
| `PATCH` | `/api/groups/:groupId/leadership/:assignmentId/end` | Bearer JWT | `owner`, `admin`                                      |
| `GET`   | `/api/groups/:groupId/admins`                       | Bearer JWT | All 5 roles                                           |
| `POST`  | `/api/groups/:groupId/admins`                       | Bearer JWT | `owner`, `admin` (`owner` required to grant `owner`)  |
| `PATCH` | `/api/groups/:groupId/admins/:adminId/revoke`       | Bearer JWT | `owner`, `admin` (`owner` required to revoke `owner`) |
| `GET`   | `/api/groups/:groupId/audit-logs`                   | Bearer JWT | `owner`, `admin`, `treasurer`, `viewer`               |
