-- =====================================================
-- Add passing-out clearance tracking to memberships
-- =====================================================

ALTER TABLE memberships
ADD COLUMN IF NOT EXISTS cleared_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS cleared_by UUID REFERENCES profiles(id);

CREATE INDEX IF NOT EXISTS idx_memberships_clearance
ON memberships (cds_group_id, service_end_date, cleared_at);
