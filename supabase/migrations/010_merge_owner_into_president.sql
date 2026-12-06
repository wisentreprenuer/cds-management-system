-- Merge the 'owner' role into 'president' so the President owns each CDS group.

BEGIN;

-- 1. Drop any active/revoked 'owner' rows that would duplicate an existing 'president' row
--    with the same revocation state on the same membership_id.
DELETE FROM public.cds_group_admins owner_row
WHERE owner_row.role = 'owner'
  AND EXISTS (
    SELECT 1
    FROM public.cds_group_admins pres_row
    WHERE pres_row.membership_id = owner_row.membership_id
      AND pres_row.role = 'president'
      AND (
        (owner_row.revoked_at IS NULL AND pres_row.revoked_at IS NULL)
        OR (owner_row.revoked_at IS NOT NULL AND pres_row.revoked_at IS NOT NULL)
      )
  );

-- 2. Convert remaining 'owner' rows to 'president'.
UPDATE public.cds_group_admins
SET role = 'president'
WHERE role = 'owner';

-- 3. Update the role check constraint to remove 'owner'.
ALTER TABLE public.cds_group_admins
DROP CONSTRAINT IF EXISTS cds_group_admins_role_check;

ALTER TABLE public.cds_group_admins
ADD CONSTRAINT cds_group_admins_role_check
CHECK (
  role = ANY (
    ARRAY[
      'admin'::text,
      'president'::text,
      'vice_president'::text,
      'secretary'::text,
      'treasurer'::text,
      'payment_recorder'::text,
      'viewer'::text
    ]
  )
);

COMMIT;
