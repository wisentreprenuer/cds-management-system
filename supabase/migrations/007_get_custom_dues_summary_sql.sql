CREATE OR REPLACE FUNCTION public.get_custom_dues_summary(
    p_group_id UUID
)
RETURNS TABLE (
    due_id UUID,
    due_name TEXT,
    description TEXT,
    configured_amount NUMERIC,
    due_date DATE,
    created_at TIMESTAMPTZ,
    assigned_members BIGINT,
    total_amount_due NUMERIC,
    total_amount_paid NUMERIC,
    total_amount_waived NUMERIC,
    total_outstanding NUMERIC
)
LANGUAGE SQL
STABLE
SET search_path TO 'public', 'pg_temp'
AS $function$

    SELECT
        d.id,
        d.name,
        d.description,
        d.amount,
        MAX(po.due_date),
        d.created_at,

        COUNT(po.id),

        COALESCE(SUM(po.amount_due), 0),

        COALESCE(SUM(pa.total_paid), 0),

        COALESCE(SUM(po.amount_waived), 0),

        COALESCE(
            SUM(
                po.amount_due
                - COALESCE(pa.total_paid, 0)
                - po.amount_waived
            ),
            0
        )

    FROM dues d

    LEFT JOIN payment_obligations po
        ON po.due_id = d.id

    LEFT JOIN (
        SELECT
            obligation_id,
            SUM(amount_allocated) AS total_paid
        FROM payment_allocations
        GROUP BY obligation_id
    ) pa
        ON pa.obligation_id = po.id

    WHERE d.cds_group_id = p_group_id
      AND d.due_type = 'custom'

    GROUP BY d.id

    ORDER BY d.created_at DESC;

$function$;

REVOKE ALL ON FUNCTION public.get_custom_dues_summary(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_custom_dues_summary(UUID)
TO service_role;
