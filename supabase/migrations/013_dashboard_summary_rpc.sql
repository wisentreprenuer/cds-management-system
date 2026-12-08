-- Aggregate overall group financials and outstanding member count in PostgreSQL
CREATE OR REPLACE FUNCTION public.get_group_overall_financials(p_group_id uuid)
RETURNS TABLE (
  total_amount_due numeric,
  total_amount_waived numeric,
  total_amount_collected numeric,
  total_outstanding numeric,
  members_with_outstanding_dues bigint
)
LANGUAGE sql
STABLE
AS $$
  WITH alloc_totals AS (
    SELECT
      pa.obligation_id,
      COALESCE(SUM(pa.amount_allocated), 0)::numeric AS paid_amount
    FROM public.payment_allocations pa
    GROUP BY pa.obligation_id
  ),
  ob_summary AS (
    SELECT
      po.membership_id,
      GREATEST(po.amount_due - COALESCE(po.amount_waived, 0), 0)::numeric AS net_due,
      COALESCE(po.amount_waived, 0)::numeric AS waived_amount,
      COALESCE(at.paid_amount, 0)::numeric AS paid_amount,
      GREATEST(po.amount_due - COALESCE(po.amount_waived, 0) - COALESCE(at.paid_amount, 0), 0)::numeric AS outstanding_amount
    FROM public.payment_obligations po
    INNER JOIN public.memberships m ON m.id = po.membership_id
    LEFT JOIN alloc_totals at ON at.obligation_id = po.id
    WHERE m.cds_group_id = p_group_id
  )
  SELECT
    COALESCE(SUM(net_due), 0)::numeric AS total_amount_due,
    COALESCE(SUM(waived_amount), 0)::numeric AS total_amount_waived,
    COALESCE(SUM(paid_amount), 0)::numeric AS total_amount_collected,
    COALESCE(SUM(outstanding_amount), 0)::numeric AS total_outstanding,
    COUNT(DISTINCT membership_id) FILTER (WHERE outstanding_amount > 0)::bigint AS members_with_outstanding_dues
  FROM ob_summary;
$$;
