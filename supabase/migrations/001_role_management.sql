-- =====================================================
-- MIGRATION 001: INITIAL DATABASE SCHEMA
-- =====================================================


-- =====================================================
-- 1. CDS GROUPS
-- =====================================================

CREATE TABLE cds_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL,

    description TEXT,

    state TEXT NOT NULL,

    local_government_area TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- =====================================================
-- 2. MEMBERS
-- =====================================================

CREATE TABLE members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    state_code TEXT NOT NULL UNIQUE,

    full_name TEXT NOT NULL,

    phone_number TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_state_code
        CHECK (state_code = UPPER(TRIM(state_code)))
);


-- =====================================================
-- 3. MEMBERSHIPS
-- =====================================================

CREATE TABLE memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    member_id UUID NOT NULL UNIQUE
        REFERENCES members(id),

    cds_group_id UUID NOT NULL
        REFERENCES cds_groups(id),

    joined_on DATE NOT NULL,

    left_on DATE,

    status TEXT NOT NULL DEFAULT 'active'
        CHECK (
            status IN (
                'active',
                'inactive',
                'completed',
                'withdrawn'
            )
        ),

    monthly_dues_exempt BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_membership_dates
        CHECK (
            left_on IS NULL OR left_on >= joined_on
        )
);


-- =====================================================
-- 4. ADMINISTRATOR PROFILES
-- =====================================================

CREATE TABLE profiles (
    id UUID PRIMARY KEY
        REFERENCES auth.users(id) ON DELETE CASCADE,

    member_id UUID UNIQUE
        REFERENCES members(id),

    full_name TEXT NOT NULL,

    is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- =====================================================
-- 5. CDS GROUP ADMINISTRATORS
-- =====================================================

CREATE TABLE cds_group_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    membership_id UUID NOT NULL
        REFERENCES memberships(id),

    role TEXT NOT NULL
        CHECK (
            role IN (
                'owner',
                'admin',
                'treasurer',
                'payment_recorder',
                'viewer'
            )
        ),

    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    revoked_at TIMESTAMPTZ,

    granted_by UUID
        REFERENCES profiles(id),

    revoked_by UUID
        REFERENCES profiles(id),

    CONSTRAINT valid_admin_tenure
        CHECK (
            revoked_at IS NULL OR revoked_at >= granted_at
        )
);


-- Prevent duplicate active administrative assignments.

CREATE UNIQUE INDEX unique_active_admin_role
ON cds_group_admins (membership_id, role)
WHERE revoked_at IS NULL;


-- =====================================================
-- 6. LEADERSHIP ASSIGNMENTS
-- =====================================================

CREATE TABLE leadership_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    membership_id UUID NOT NULL
        REFERENCES memberships(id),

    position TEXT NOT NULL,

    monthly_dues_exempt BOOLEAN NOT NULL DEFAULT TRUE,

    starts_on DATE NOT NULL,

    ends_on DATE,

    assigned_by UUID
        REFERENCES profiles(id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_leadership_tenure
        CHECK (
            ends_on IS NULL OR ends_on >= starts_on
        )
);


-- Prevent a member from holding multiple active
-- leadership assignments simultaneously.

CREATE UNIQUE INDEX unique_active_leadership_position
ON leadership_assignments (membership_id)
WHERE ends_on IS NULL;


-- =====================================================
-- 7. INDEXES
-- =====================================================

CREATE INDEX idx_memberships_group
ON memberships(cds_group_id);

CREATE INDEX idx_memberships_status
ON memberships(status);

CREATE INDEX idx_admins_membership
ON cds_group_admins(membership_id);

CREATE INDEX idx_leadership_membership
ON leadership_assignments(membership_id);


-- =====================================================
-- 8. ENABLE ROW LEVEL SECURITY
-- =====================================================

ALTER TABLE cds_groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE members ENABLE ROW LEVEL SECURITY;

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE cds_group_admins ENABLE ROW LEVEL SECURITY;

ALTER TABLE leadership_assignments ENABLE ROW LEVEL SECURITY;

ALTER TABLE memberships
ADD COLUMN service_end_date DATE;
