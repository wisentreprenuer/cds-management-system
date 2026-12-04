-- =====================================================
-- MIGRATION 004
-- MONTHLY DUES ENGINE
-- =====================================================


-- =====================================================
-- 1. HISTORICAL DUES AMOUNTS
-- =====================================================

CREATE TABLE due_amount_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    due_id UUID NOT NULL
        REFERENCES dues(id),

    amount NUMERIC(12,2) NOT NULL
        CHECK (amount > 0),

    effective_from DATE NOT NULL,

    created_by UUID REFERENCES profiles(id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_effective_date
        CHECK (EXTRACT(DAY FROM effective_from) = 1),

    UNIQUE (due_id, effective_from)
);


CREATE INDEX idx_due_amount_history_due_date
ON due_amount_history(due_id, effective_from DESC);


-- Record the existing dues amounts as their initial rates.

INSERT INTO due_amount_history (
    due_id,
    amount,
    effective_from
)
SELECT
    id,
    amount,
    DATE_TRUNC('month', created_at)::DATE
FROM dues;


-- =====================================================
-- 2. LEADERSHIP ASSIGNMENTS
-- =====================================================

-- Add the CDS group directly to leadership assignments.

ALTER TABLE leadership_assignments
ADD COLUMN cds_group_id UUID;


-- Populate it using the member's existing membership.

UPDATE leadership_assignments la
SET cds_group_id = m.cds_group_id
FROM memberships m
WHERE m.id = la.membership_id;


ALTER TABLE leadership_assignments
ALTER COLUMN cds_group_id SET NOT NULL;


ALTER TABLE leadership_assignments
ADD CONSTRAINT leadership_group_fk
FOREIGN KEY (cds_group_id)
REFERENCES cds_groups(id);


-- Remove the old index that prevented members from
-- holding multiple leadership positions.

DROP INDEX unique_active_leadership_position;


-- Enable GiST support for equality comparisons on UUID
-- and text expressions.

CREATE EXTENSION IF NOT EXISTS btree_gist;


-- Prevent two members from holding the same position
-- during overlapping periods within one CDS group.
--
-- Different positions can be held by the same member.
-- Historical appointments are preserved.

ALTER TABLE leadership_assignments
ADD CONSTRAINT no_overlapping_group_positions
EXCLUDE USING gist (
    cds_group_id WITH =,
    (LOWER(TRIM(position))) WITH =,
    DATERANGE(starts_on, ends_on, '[]') WITH &&
);


-- =====================================================
-- 3. VALIDATE LEADERSHIP GROUP MEMBERSHIP
-- =====================================================

CREATE OR REPLACE FUNCTION validate_leadership_group()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    membership_group UUID;
BEGIN

    SELECT cds_group_id
    INTO membership_group
    FROM memberships
    WHERE id = NEW.membership_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Membership does not exist.';
    END IF;

    IF membership_group <> NEW.cds_group_id THEN
        RAISE EXCEPTION
            'Leadership assignment must belong to the member''s CDS group.';
    END IF;

    RETURN NEW;

END;
$$;


CREATE TRIGGER trg_validate_leadership_group
BEFORE INSERT OR UPDATE OF membership_id, cds_group_id
ON leadership_assignments
FOR EACH ROW
EXECUTE FUNCTION validate_leadership_group();


-- =====================================================
-- 4. MONTHLY OBLIGATION GENERATOR
-- =====================================================

CREATE OR REPLACE FUNCTION generate_monthly_obligations(
    target_month DATE
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE

    month_start DATE;
    month_end DATE;

    generated_count INTEGER := 0;

    missing_rate_count INTEGER;

BEGIN

    IF target_month IS NULL THEN
        RAISE EXCEPTION 'A target month must be supplied.';
    END IF;


    -- Normalize the supplied date to the first day
    -- of its calendar month.

    month_start :=
        DATE_TRUNC('month', target_month)::DATE;

    month_end :=
        (month_start + INTERVAL '1 month - 1 day')::DATE;


    -- Ensure every active monthly dues configuration
    -- has a rate applicable to the target month.

    SELECT COUNT(*)
    INTO missing_rate_count

    FROM dues d

    WHERE d.due_type = 'monthly'
      AND d.is_active = TRUE

      AND NOT EXISTS (
          SELECT 1
          FROM due_amount_history dah
          WHERE dah.due_id = d.id
            AND dah.effective_from <= month_start
      );


    IF missing_rate_count > 0 THEN
        RAISE EXCEPTION
            'Some active monthly dues configurations have no applicable historical rate for %.',
            month_start;
    END IF;


    -- Generate obligations for eligible members.

    INSERT INTO payment_obligations (
        membership_id,
        due_id,
        billing_period,
        amount_due
    )

    SELECT

        m.id,
        d.id,
        month_start,
        rate.amount

    FROM dues d

    JOIN memberships m
        ON m.cds_group_id = d.cds_group_id

    -- Retrieve the latest rate applicable to this month.

    CROSS JOIN LATERAL (

        SELECT dah.amount

        FROM due_amount_history dah

        WHERE dah.due_id = d.id
          AND dah.effective_from <= month_start

        ORDER BY dah.effective_from DESC

        LIMIT 1

    ) rate


    WHERE d.due_type = 'monthly'
      AND d.is_active = TRUE

      -- Member must have joined by this month.

      AND m.joined_on <= month_end

      -- Passing-out month is included.

      AND m.service_end_date IS NOT NULL
      AND m.service_end_date >= month_start

      -- Leaving month is included.
      -- Subsequent months are excluded.

      AND (
          m.left_on IS NULL
          OR m.left_on >= month_start
      )

      -- Exclude manually exempted members.

      AND m.monthly_dues_exempt = FALSE

      -- Exclude members holding any exempt leadership
      -- position during any part of this month.

      AND NOT EXISTS (

          SELECT 1

          FROM leadership_assignments la

          WHERE la.membership_id = m.id

            AND la.monthly_dues_exempt = TRUE

            AND la.starts_on <= month_end

            AND (
                la.ends_on IS NULL
                OR la.ends_on >= month_start
            )

      )


    -- Prevent duplicate monthly obligations.

    ON CONFLICT (
        membership_id,
        due_id,
        billing_period
    )
    WHERE billing_period IS NOT NULL

    DO NOTHING;


    GET DIAGNOSTICS generated_count = ROW_COUNT;

    RETURN generated_count;

END;
$$;


-- =====================================================
-- 5. PERFORMANCE INDEXES
-- =====================================================

CREATE INDEX idx_leadership_group
ON leadership_assignments(cds_group_id);

CREATE INDEX idx_memberships_service_end
ON memberships(service_end_date);



-- =====================================================
-- END OF MIGRATION 004
-- =====================================================
