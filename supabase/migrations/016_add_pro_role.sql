-- =====================================================
-- Add "pro" as a system role in cds_group_admins.
--
-- PRO is a read-only office (same route permissions as
-- "viewer", but a distinct singular role: like president,
-- vice_president, secretary, treasurer and
-- payment_recorder, only one member may hold it per
-- group at a time — enforced in governanceService).
-- "viewer" itself remains multi-holder (e.g. several
-- former holders keeping read-only access after transfers).
--
-- IMPORTANT: Apply this BEFORE deploying/using code that
-- assigns the "pro" role, otherwise inserts will fail
-- the CHECK constraint.
-- =====================================================

ALTER TABLE cds_group_admins
DROP CONSTRAINT IF EXISTS cds_group_admins_role_check;

ALTER TABLE cds_group_admins
ADD CONSTRAINT cds_group_admins_role_check
CHECK (
    role IN (
        'owner',
        'admin',
        'president',
        'vice_president',
        'secretary',
        'treasurer',
        'payment_recorder',
        'pro',
        'viewer'
    )
);
