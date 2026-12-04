-- =========================================
-- 1. DUES
-- =========================================

CREATE TABLE dues (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    cds_group_id UUID NOT NULL
        REFERENCES cds_groups(id),

    name TEXT NOT NULL,

    description TEXT,

    due_type TEXT NOT NULL
        CHECK (
            due_type IN (
                'monthly',
                'custom'
            )
        ),

    amount NUMERIC(12,2) NOT NULL
        CHECK (amount > 0),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_by UUID REFERENCES profiles(id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- Only one active monthly dues definition per CDS group.

CREATE UNIQUE INDEX unique_active_monthly_due
ON dues(cds_group_id)
WHERE due_type = 'monthly' AND is_active = TRUE;


CREATE INDEX idx_dues_group
ON dues(cds_group_id);




-- =========================================
-- 2. PAYMENT OBLIGATIONS
-- =========================================

CREATE TABLE payment_obligations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    membership_id UUID NOT NULL
        REFERENCES memberships(id),

    due_id UUID NOT NULL
        REFERENCES dues(id),

    billing_period DATE,

    amount_due NUMERIC(12,2) NOT NULL
        CHECK (amount_due > 0),

    due_date DATE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_billing_period
        CHECK (
            billing_period IS NULL
            OR EXTRACT(DAY FROM billing_period) = 1
        )
);


-- Prevent duplicate monthly obligations.

CREATE UNIQUE INDEX unique_monthly_obligation
ON payment_obligations (
    membership_id,
    due_id,
    billing_period
)
WHERE billing_period IS NOT NULL;


-- Prevent duplicate custom due obligations.

CREATE UNIQUE INDEX unique_custom_obligation
ON payment_obligations (
    membership_id,
    due_id
)
WHERE billing_period IS NULL;


CREATE INDEX idx_obligations_membership
ON payment_obligations(membership_id);

CREATE INDEX idx_obligations_due
ON payment_obligations(due_id);



-- =========================================
-- 3. PAYMENTS
-- =========================================

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    membership_id UUID NOT NULL
        REFERENCES memberships(id),

    amount_received NUMERIC(12,2) NOT NULL
        CHECK (amount_received > 0),

    payment_method TEXT NOT NULL DEFAULT 'bank_transfer',

    reference TEXT,

    notes TEXT,

    recorded_by UUID NOT NULL
        REFERENCES profiles(id),

    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


CREATE INDEX idx_payments_membership
ON payments(membership_id);

CREATE INDEX idx_payments_recorded_by
ON payments(recorded_by);




-- =========================================
-- 4. PAYMENT ALLOCATIONS
-- =========================================

CREATE TABLE payment_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    payment_id UUID NOT NULL
        REFERENCES payments(id),

    obligation_id UUID NOT NULL
        REFERENCES payment_obligations(id),

    amount_allocated NUMERIC(12,2) NOT NULL
        CHECK (amount_allocated > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (payment_id, obligation_id)
);


CREATE INDEX idx_allocations_payment
ON payment_allocations(payment_id);

CREATE INDEX idx_allocations_obligation
ON payment_allocations(obligation_id);





-- =========================================
-- 5. AUDIT LOGS
-- =========================================

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    cds_group_id UUID
        REFERENCES cds_groups(id),

    actor_id UUID
        REFERENCES profiles(id),

    action TEXT NOT NULL,

    entity_type TEXT NOT NULL,

    entity_id UUID,

    old_values JSONB,

    new_values JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


CREATE INDEX idx_audit_group
ON audit_logs(cds_group_id);

CREATE INDEX idx_audit_actor
ON audit_logs(actor_id);

CREATE INDEX idx_audit_created
ON audit_logs(created_at);




-- =========================================
-- 6. ENABLE ROW LEVEL SECURITY
-- =========================================

ALTER TABLE dues ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_obligations ENABLE ROW LEVEL SECURITY;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
