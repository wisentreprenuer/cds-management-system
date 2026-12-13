-- =====================================================
-- Promote Ugochukwu Faith Chioma (AB/26A/0556) in
-- Digital Literacy CDS from post-transfer "viewer"
-- (backfilled by 015) to "payment_recorder", so she can
-- help with payment recording / dues updates while the
-- group is still onboarding data.
--
-- Scoped tightly: only her active viewer row in this
-- group is updated. Verified beforehand that no other
-- member currently holds payment_recorder in this group
-- (singular-role rule). Re-running is a no-op because
-- the WHERE clause requires role = 'viewer'.
-- =====================================================

UPDATE public.cds_group_admins cga
SET role = 'payment_recorder'
FROM public.memberships m
JOIN public.members mem ON mem.id = m.member_id
JOIN public.cds_groups g ON g.id = m.cds_group_id
WHERE cga.membership_id = m.id
  AND mem.state_code = 'AB/26A/0556'
  AND g.name = 'Digital Literacy CDS'
  AND cga.role = 'viewer'
  AND cga.revoked_at IS NULL
RETURNING cga.id, cga.membership_id, cga.role, cga.granted_at;
