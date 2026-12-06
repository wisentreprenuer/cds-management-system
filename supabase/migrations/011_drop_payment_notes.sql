-- =====================================================
-- Remove unnecessary notes column from payments table
-- =====================================================

DROP FUNCTION IF EXISTS public.record_cds_payment(
    uuid, uuid, numeric, text, text, text, uuid, jsonb
);

CREATE OR REPLACE FUNCTION public.record_cds_payment(
    p_group_id uuid,
    p_membership_id uuid,
    p_amount_received numeric,
    p_payment_method text,
    p_reference text,
    p_recorded_by uuid,
    p_allocations jsonb
)
RETURNS TABLE(payment_id uuid, allocations_created integer)
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    new_payment_id UUID;
    allocation_count INTEGER := 0;
    allocation_record RECORD;
BEGIN
    IF p_amount_received IS NULL OR p_amount_received <= 0 THEN
        RAISE EXCEPTION 'Payment amount must be greater than zero.';
    END IF;

    IF p_allocations IS NULL THEN
        p_allocations := '[]'::JSONB;
    END IF;

    IF jsonb_typeof(p_allocations) <> 'array' THEN
        RAISE EXCEPTION 'Allocations must be provided as a JSON array.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM memberships
        WHERE id = p_membership_id
          AND cds_group_id = p_group_id
    ) THEN
        RAISE EXCEPTION 'Membership does not belong to this CDS group.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM profiles p
        JOIN memberships m
            ON m.member_id = p.member_id
        JOIN cds_group_admins cga
            ON cga.membership_id = m.id
        WHERE p.id = p_recorded_by
          AND m.cds_group_id = p_group_id
          AND cga.revoked_at IS NULL
          AND cga.role IN ('treasurer', 'payment_recorder')
    ) THEN
        RAISE EXCEPTION 'Only treasurer or payment_recorder can record payments for this CDS group.';
    END IF;

    FOR allocation_record IN
        SELECT *
        FROM jsonb_to_recordset(p_allocations)
        AS allocation(
            obligation_id UUID,
            amount NUMERIC(12,2)
        )
    LOOP
        IF allocation_record.obligation_id IS NULL
           OR allocation_record.amount IS NULL
           OR allocation_record.amount <= 0 THEN
            RAISE EXCEPTION 'Each allocation must have a valid obligation ID and positive amount.';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM payment_obligations po
            WHERE po.id = allocation_record.obligation_id
              AND po.membership_id = p_membership_id
        ) THEN
            RAISE EXCEPTION 'An allocation references an obligation that does not belong to this member.';
        END IF;
    END LOOP;

    IF (
        SELECT COUNT(*)
        FROM jsonb_to_recordset(p_allocations)
        AS allocation(obligation_id UUID, amount NUMERIC)
    ) <> (
        SELECT COUNT(DISTINCT obligation_id)
        FROM jsonb_to_recordset(p_allocations)
        AS allocation(obligation_id UUID, amount NUMERIC)
    ) THEN
        RAISE EXCEPTION 'Duplicate obligation IDs are not allowed.';
    END IF;

    INSERT INTO payments (
        membership_id,
        amount_received,
        payment_method,
        reference,
        recorded_by
    )
    VALUES (
        p_membership_id,
        p_amount_received,
        COALESCE(p_payment_method, 'bank_transfer'),
        p_reference,
        p_recorded_by
    )
    RETURNING id INTO new_payment_id;

    INSERT INTO payment_allocations (
        payment_id,
        obligation_id,
        amount_allocated
    )
    SELECT
        new_payment_id,
        allocation.obligation_id,
        allocation.amount
    FROM jsonb_to_recordset(p_allocations)
    AS allocation(
        obligation_id UUID,
        amount NUMERIC(12,2)
    );

    GET DIAGNOSTICS allocation_count = ROW_COUNT;

    RETURN QUERY
    SELECT new_payment_id, allocation_count;
END;
$function$;

ALTER TABLE payments DROP COLUMN IF EXISTS notes;
