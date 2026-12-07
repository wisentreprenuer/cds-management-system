-- Enforce that a member can hold at most one active leadership position
-- and at most one active administrative role at any given time.

BEGIN;

-- 1. End any older duplicate active leadership assignments per membership_id,
--    keeping only the most recently started/created one active.
WITH ranked_positions AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY membership_id
      ORDER BY starts_on DESC, created_at DESC, id DESC
    ) AS rn
  FROM public.leadership_assignments
  WHERE ends_on IS NULL
)
UPDATE public.leadership_assignments la
SET ends_on = GREATEST(la.starts_on, CURRENT_DATE)
FROM ranked_positions rp
WHERE la.id = rp.id
  AND rp.rn > 1;

-- 2. Revoke any older duplicate active administrative roles per membership_id,
--    keeping only the most recently granted one active.
WITH ranked_roles AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY membership_id
      ORDER BY granted_at DESC, id DESC
    ) AS rn
  FROM public.cds_group_admins
  WHERE revoked_at IS NULL
)
UPDATE public.cds_group_admins cga
SET revoked_at = NOW()
FROM ranked_roles rr
WHERE cga.id = rr.id
  AND rr.rn > 1;

-- 3. Add partial unique indexes to guarantee at most one active position and one active role per member.
CREATE UNIQUE INDEX IF NOT EXISTS leadership_one_active_position_per_member
ON public.leadership_assignments (membership_id)
WHERE ends_on IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS admins_one_active_role_per_member
ON public.cds_group_admins (membership_id)
WHERE revoked_at IS NULL;

COMMIT;
