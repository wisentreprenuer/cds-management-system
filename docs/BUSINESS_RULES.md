# Business Rules

## 1. Member Identity & Membership Lifecycle

- **Permanent Identity:** `call_up_number` is mandatory and unique; `registration_number` is optional and unique when provided. `state_code` is unique per member record but is not treated as permanent identity.
- **Single Active Membership:** A Corp Member can hold only one `active` CDS membership at a time, while historical memberships (`inactive`, `completed`, `withdrawn`, `relocated`) are preserved.
- **No Destructive Deletion:** Members and historical financial records are never deleted when a membership ends.

## 2. Monthly Dues & Historical Rates

- Monthly obligations start in the member's joining month (`joined_on`) and continue through their passing-out month (`service_end_date`), inclusive.
- Rate changes are stored in `due_amount_history` with `effective_from` normalized to the 1st of the month. Existing obligations retain their recorded `amount_due`; new rates apply only to future obligations.

## 3. Executive Exemptions

- Leadership positions are data-driven (`leadership_assignments.position` free-text with case-insensitive non-overlapping date-range enforcement per group).
- Any member holding an exempt leadership assignment during any part of a billing month (`starts_on <= month_end` and `ends_on IS NULL OR ends_on >= month_start`) is exempt from monthly dues for that entire month. Monthly dues resume the month after `ends_on`.

## 4. Relocation Policy & Financial Waiver

- When a member relocates on date `D`, `mark_membership_relocated` sets `status = 'relocated'`, sets `left_on = D`, revokes active group admin permissions, logs to `audit_logs`, and stops future monthly obligation generation.
- **Relocation Month Waiver:** For the departure month (`DATE_TRUNC('month', D)`), any unpaid balance is waived via `amount_waived` while preserving any payments already made. Earlier unpaid months remain outstanding.

## 5. Payments, Allocations & Unapplied Credit

- **Outstanding Balance Formula:** `amount_due - amount_paid - amount_waived` (never negative).
- **Unapplied Credit Formula:** `amount_received - SUM(amount_allocated)`. Excess payment amounts remain on the original payment as unapplied credit and can be allocated later via `POST /api/groups/:groupId/payments/:paymentId/allocations`.
- All backend financial math uses `BigInt` integer kobo (`apps/server/src/utils/money.js`).

## 6. Custom Dues

- Custom dues (`due_type = 'custom'`) can be assigned to all active members in a group or a selected subset of active memberships.
- Each assignment creates a `payment_obligations` row storing its own `amount_due`.

## 7. Administrative Succession

- Leadership positions (`leadership_assignments`) are separate from application authorization roles (`cds_group_admins`).
- Granting or revoking roles records `granted_by`/`granted_at` and `revoked_by`/`revoked_at`, and writes to `audit_logs`. The last remaining `owner` cannot be revoked.
