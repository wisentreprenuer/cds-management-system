# Database Schema

## 1. Migration Status

The repository contains SQL migrations `001`–`007` in `supabase/migrations/`:

- `001_role_management.sql` — Core tables (`cds_groups`, `members`, `memberships`, `profiles`, `cds_group_admins`, `leadership_assignments`), RLS enablement, `service_end_date`.
- `002_financial_management.sql` — `dues`, `payment_obligations`, `payments`, `payment_allocations`, `audit_logs`, unique indexes.
- `003_database_integrity.sql` — `valid_service_end_date`, `trg_validate_obligation_group`, `trg_validate_payment_allocation`, financial indexes.
- `004_monthly_dues_engine.sql` — `due_amount_history`, `leadership_assignments.cds_group_id`, `no_overlapping_group_positions` GiST exclusion constraint, `generate_monthly_obligations(DATE)`.
- `005_add_permanent_nysc_identity_sql.sql` — `call_up_number`, `registration_number`, normalization checks, partial unique indexes.
- `006_custom_dues_sql.sql` — `create_custom_due(...)` `SECURITY DEFINER` RPC.
- `007_get_custom_dues_summary_sql.sql` — `get_custom_dues_summary(UUID)` RPC.

> **Note:** Additional schema objects (`states`, `lgas`, `cds_groups.lga_id`, `payment_obligations.amount_waived`, `relocated` status, `monthly_obligation_generation_runs`, and RPCs `register_cds_member`, `mark_membership_relocated`, `record_cds_payment`, `allocate_payment_credit`) were applied in Supabase outside `001`–`007` and are verified in the live database.

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
  states ||--o{ lgas : contains
  lgas ||--o{ cds_groups : hosts
  cds_groups ||--o{ memberships : has
  members ||--o{ memberships : holds
  members ||--o| profiles : links
  memberships ||--o{ cds_group_admins : granted
  memberships ||--o{ leadership_assignments : appointed
  cds_groups ||--o{ dues : defines
  dues ||--o{ due_amount_history : rates
  dues ||--o{ payment_obligations : generates
  memberships ||--o{ payment_obligations : owes
  memberships ||--o{ payments : submits
  payments ||--o{ payment_allocations : distributes
  payment_obligations ||--o{ payment_allocations : settles
  cds_groups ||--o{ audit_logs : tracks
```

## 3. Core Tables & Constraints

### `members`

- `id` (`UUID`, PK)
- `state_code` (`TEXT`, `UNIQUE`, `NOT NULL`, `CHECK (state_code = UPPER(TRIM(state_code)))`)
- `call_up_number` (`TEXT`, partial unique index `members_call_up_number_unique` where not null, uppercase trimmed check)
- `registration_number` (`TEXT`, partial unique index `members_registration_number_unique` where not null, uppercase trimmed check)
- `full_name` (`TEXT`, `NOT NULL`), `phone_number` (`TEXT`)

### `memberships`

- `id` (`UUID`, PK), `member_id` (`UUID` FK `members`), `cds_group_id` (`UUID` FK `cds_groups`)
- `joined_on` (`DATE`, `NOT NULL`), `service_end_date` (`DATE`, `CHECK >= joined_on`), `left_on` (`DATE`, `CHECK >= joined_on`)
- `status` (`active`, `inactive`, `completed`, `withdrawn`, `relocated`)
- `monthly_dues_exempt` (`BOOLEAN`, default `FALSE`)
- Partial unique index enforces at most one `active` membership per member.

### `cds_group_admins`

- `id` (`UUID`, PK), `membership_id` (`UUID` FK `memberships`)
- `role` (`owner`, `admin`, `treasurer`, `payment_recorder`, `viewer`)
- `granted_at`, `revoked_at` (`CHECK (revoked_at IS NULL OR revoked_at >= granted_at)`), `granted_by`, `revoked_by`
- Partial unique index `unique_active_admin_role` on `(membership_id, role) WHERE revoked_at IS NULL`.

### `leadership_assignments`

- `id` (`UUID`, PK), `membership_id` (`UUID`), `cds_group_id` (`UUID`), `position` (`TEXT`), `monthly_dues_exempt` (`BOOLEAN`), `starts_on`, `ends_on`, `assigned_by`
- Exclusion constraint `no_overlapping_group_positions` (`btree_gist`) prevents two members from holding the same case-insensitive trimmed `position` in the same group during overlapping date ranges.

### `dues` & `due_amount_history`

- `dues`: `id`, `cds_group_id`, `name`, `description`, `due_type` (`monthly` | `custom`), `amount` (`NUMERIC(12,2) > 0`), `is_active`, `created_by`. Unique active monthly due per group (`unique_active_monthly_due`).
- `due_amount_history`: `id`, `due_id`, `amount`, `effective_from` (`DAY = 1`), `UNIQUE (due_id, effective_from)`.

### `payment_obligations`, `payments`, `payment_allocations`

- `payment_obligations`: `id`, `membership_id`, `due_id`, `billing_period` (`DAY = 1` or `NULL`), `amount_due > 0`, `amount_waived`, `due_date`. Unique indexes prevent duplicate monthly (`unique_monthly_obligation`) or custom (`unique_custom_obligation`) obligations.
- `payments`: `id`, `membership_id`, `amount_received > 0`, `payment_method`, `reference`, `notes`, `recorded_by`, `received_at`.
- `payment_allocations`: `id`, `payment_id`, `obligation_id`, `amount_allocated > 0`, `UNIQUE (payment_id, obligation_id)`.

### `audit_logs`

- `id`, `cds_group_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `old_values` (`JSONB`), `new_values` (`JSONB`), `created_at`.

## 4. Triggers & Functions

- `trg_validate_obligation_group`: Ensures `payment_obligations.membership_id` and `due_id` belong to the same `cds_group_id`.
- `trg_validate_payment_allocation`: Locks `payments` and `payment_obligations` (`FOR UPDATE`), verifies same membership, and prevents over-allocation of payment or overpayment of obligation.
- `trg_validate_leadership_group`: Ensures `leadership_assignments.cds_group_id` matches `memberships.cds_group_id`.
- `generate_monthly_obligations(target_month DATE)`: Generates monthly obligations using the latest applicable `due_amount_history` rate while respecting `joined_on`, `service_end_date`, `left_on`, `monthly_dues_exempt`, and `leadership_assignments`.
- `create_custom_due(...)` & `get_custom_dues_summary(UUID)`: Restricted to `service_role` with `SET search_path TO 'public', 'pg_temp'`.

## 5. Row Level Security (RLS)

RLS is enabled on all core tables (`001`, `002`). Because the Express backend connects using `SUPABASE_SERVICE_ROLE_KEY` (which bypasses RLS), all access control is enforced by `authenticateUser` + `authorizeGroupRole` middleware and group-ownership checks in Express services.
