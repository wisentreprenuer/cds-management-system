-- =====================================================
-- Backfill read-only (viewer) access for members who
-- transferred a role/position BEFORE post-transfer
-- view-only access was introduced in code.
--
-- Candidates are taken from audit_logs transfers
-- (leadership_transferred / admin_role_transferred):
-- the outgoing holder (old_values.from_membership_id)
-- gets a "viewer" grant ONLY IF they are still an
-- active member of that group and currently hold no
-- active role (so nobody who later received another
-- role, and nobody already granted viewer, is touched).
-- Safe to re-run: the NOT EXISTS guard makes it idempotent.
-- =====================================================

INSERT INTO public.cds_group_admins (membership_id, role, granted_by)
SELECT
  o.membership_id,
  'viewer',
  o.actor_id
FROM (
  SELECT DISTINCT ON ((a.old_values->>'from_membership_id')::uuid, a.cds_group_id)
    (a.old_values->>'from_membership_id')::uuid AS membership_id,
    a.cds_group_id,
    a.actor_id
  FROM public.audit_logs a
  WHERE a.action IN ('leadership_transferred', 'admin_role_transferred')
    AND a.old_values IS NOT NULL
    AND a.old_values->>'from_membership_id' IS NOT NULL
  ORDER BY (a.old_values->>'from_membership_id')::uuid, a.cds_group_id, a.created_at DESC
) o
JOIN public.memberships m
  ON m.id = o.membership_id
  AND m.cds_group_id = o.cds_group_id
  AND m.status = 'active'
WHERE NOT EXISTS (
  SELECT 1
  FROM public.cds_group_admins cga
  WHERE cga.membership_id = o.membership_id
    AND cga.revoked_at IS NULL
)
RETURNING membership_id, role, granted_at;
