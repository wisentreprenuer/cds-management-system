-- ==========================================
-- MIGRATION 003
-- DATABASE INTEGRITY AND BUSINESS RULES
-- ==========================================


-- 1. VALIDATE SERVICE END DATE
-- A member's passing-out date cannot precede
-- their CDS membership joining date.

ALTER TABLE memberships
ADD CONSTRAINT valid_service_end_date
CHECK (
    service_end_date IS NULL
    OR service_end_date >= joined_on
);


-- 2. ENSURE DUES BELONG TO THE CORRECT GROUP
-- An obligation must reference a membership
-- and a due belonging to the same CDS group.

CREATE OR REPLACE FUNCTION validate_obligation_group()
RETURNS TRIGGER AS $$
DECLARE
    membership_group UUID;
    due_group UUID;
BEGIN
    SELECT cds_group_id
    INTO membership_group
    FROM memberships
    WHERE id = NEW.membership_id;

    SELECT cds_group_id
    INTO due_group
    FROM dues
    WHERE id = NEW.due_id;

    IF membership_group IS DISTINCT FROM due_group THEN
        RAISE EXCEPTION
            'The obligation and membership must belong to the same CDS group.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE TRIGGER trg_validate_obligation_group
BEFORE INSERT OR UPDATE OF membership_id, due_id
ON payment_obligations
FOR EACH ROW
EXECUTE FUNCTION validate_obligation_group();


-- 3. VALIDATE PAYMENT ALLOCATIONS
-- Prevent allocations from exceeding:
-- a. The payment amount received.
-- b. The obligation amount due.
-- c. The member's actual obligation.

CREATE OR REPLACE FUNCTION validate_payment_allocation()
RETURNS TRIGGER AS $$
DECLARE
    payment_membership UUID;
    payment_amount NUMERIC(12,2);

    obligation_membership UUID;
    obligation_amount NUMERIC(12,2);

    allocated_payment NUMERIC(12,2);
    allocated_obligation NUMERIC(12,2);
BEGIN

    -- Lock payment and retrieve its details.
    SELECT membership_id, amount_received
    INTO payment_membership, payment_amount
    FROM payments
    WHERE id = NEW.payment_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment does not exist.';
    END IF;


    -- Lock obligation and retrieve its details.
    SELECT membership_id, amount_due
    INTO obligation_membership, obligation_amount
    FROM payment_obligations
    WHERE id = NEW.obligation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment obligation does not exist.';
    END IF;


    -- Ensure the payment and obligation
    -- belong to the same member.
    IF payment_membership <> obligation_membership THEN
        RAISE EXCEPTION
            'A payment can only be allocated to its member''s obligations.';
    END IF;


    -- Calculate existing allocations for this payment.
    SELECT COALESCE(SUM(amount_allocated), 0)
    INTO allocated_payment
    FROM payment_allocations
    WHERE payment_id = NEW.payment_id
      AND (
          TG_OP = 'INSERT'
          OR id <> NEW.id
      );


    -- Calculate existing allocations for this obligation.
    SELECT COALESCE(SUM(amount_allocated), 0)
    INTO allocated_obligation
    FROM payment_allocations
    WHERE obligation_id = NEW.obligation_id
      AND (
          TG_OP = 'INSERT'
          OR id <> NEW.id
      );


    -- Prevent over-allocation of payment.
    IF allocated_payment + NEW.amount_allocated > payment_amount THEN
        RAISE EXCEPTION
            'Allocation exceeds the amount received in this payment.';
    END IF;


    -- Prevent overpayment of obligation.
    IF allocated_obligation + NEW.amount_allocated > obligation_amount THEN
        RAISE EXCEPTION
            'Allocation exceeds the outstanding obligation.';
    END IF;


    RETURN NEW;
END;
$$ LANGUAGE plpgsql;


CREATE TRIGGER trg_validate_payment_allocation
BEFORE INSERT OR UPDATE
ON payment_allocations
FOR EACH ROW
EXECUTE FUNCTION validate_payment_allocation();


-- 4. INDEXES FOR COMMON FINANCIAL QUERIES

CREATE INDEX idx_obligations_billing_period
ON payment_obligations(billing_period);

CREATE INDEX idx_obligations_due_date
ON payment_obligations(due_date);

CREATE INDEX idx_leadership_dates
ON leadership_assignments(starts_on, ends_on);


-- ==========================================
-- END OF MIGRATION 003
-- ==========================================
