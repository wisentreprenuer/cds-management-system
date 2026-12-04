CREATE OR REPLACE FUNCTION public.create_custom_due(
    p_group_id UUID,
    p_name TEXT,
    p_description TEXT,
    p_amount NUMERIC,
    p_due_date DATE,
    p_membership_ids UUID[],
    p_created_by UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$

DECLARE
    v_due_id UUID;
    v_assigned_count INTEGER;

BEGIN

    -- 1. Validate required information.

    IF p_group_id IS NULL OR p_created_by IS NULL THEN
        RAISE EXCEPTION 'Group and creator are required.';
    END IF;

    IF p_name IS NULL OR TRIM(p_name) = '' THEN
        RAISE EXCEPTION 'Due name is required.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Due amount must be greater than zero.';
    END IF;

    -- 2. Confirm the CDS group exists.

    IF NOT EXISTS (
        SELECT 1
        FROM cds_groups
        WHERE id = p_group_id
    ) THEN
        RAISE EXCEPTION 'CDS group not found.';
    END IF;

    -- 3. Confirm the creator has a profile.

    IF NOT EXISTS (
        SELECT 1
        FROM profiles
        WHERE id = p_created_by
    ) THEN
        RAISE EXCEPTION 'Administrator profile not found.';
    END IF;

    -- 4. Validate specifically selected memberships.

    IF p_membership_ids IS NOT NULL THEN

        IF CARDINALITY(p_membership_ids) = 0 THEN
            RAISE EXCEPTION 'Select at least one member.';
        END IF;

        IF CARDINALITY(p_membership_ids) <>
           (
               SELECT COUNT(DISTINCT member_id)
               FROM UNNEST(p_membership_ids) AS member_id
           ) THEN
            RAISE EXCEPTION 'Duplicate membership IDs supplied.';
        END IF;

        IF (
            SELECT COUNT(*)
            FROM memberships
            WHERE id = ANY(p_membership_ids)
              AND cds_group_id = p_group_id
              AND status = 'active'
        ) <> CARDINALITY(p_membership_ids) THEN

            RAISE EXCEPTION
                'One or more selected memberships are invalid or inactive.';

        END IF;

    END IF;

    -- 5. Create the custom due.

    INSERT INTO dues (
        cds_group_id,
        name,
        description,
        due_type,
        amount,
        created_by
    )
    VALUES (
        p_group_id,
        TRIM(p_name),
        p_description,
        'custom',
        p_amount,
        p_created_by
    )
    RETURNING id INTO v_due_id;

    -- 6. Create obligations for the intended members.

    IF p_membership_ids IS NULL THEN

        INSERT INTO payment_obligations (
            membership_id,
            due_id,
            billing_period,
            amount_due,
            due_date
        )
        SELECT
            id,
            v_due_id,
            NULL,
            p_amount,
            p_due_date
        FROM memberships
        WHERE cds_group_id = p_group_id
          AND status = 'active';

    ELSE

        INSERT INTO payment_obligations (
            membership_id,
            due_id,
            billing_period,
            amount_due,
            due_date
        )
        SELECT
            id,
            v_due_id,
            NULL,
            p_amount,
            p_due_date
        FROM memberships
        WHERE id = ANY(p_membership_ids);

    END IF;

    GET DIAGNOSTICS v_assigned_count = ROW_COUNT;

    IF v_assigned_count = 0 THEN
        RAISE EXCEPTION 'No eligible members found for this due.';
    END IF;

    -- 7. Return the result.

    RETURN JSONB_BUILD_OBJECT(
        'success', TRUE,
        'due_id', v_due_id,
        'due_name', TRIM(p_name),
        'amount', p_amount,
        'assigned_members', v_assigned_count
    );

END;

$function$;

-- Restrict execution to the trusted backend.

REVOKE ALL ON FUNCTION public.create_custom_due(
    UUID, TEXT, TEXT, NUMERIC, DATE, UUID[], UUID
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_custom_due(
    UUID, TEXT, TEXT, NUMERIC, DATE, UUID[], UUID
) TO service_role;
