-- Filter obligations to p_group_id first before aggregating payment_allocations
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
SET search_path = public, pg_temp
AS $$
  WITH group_obligations AS (
    SELECT
      po.id,
      po.membership_id,
      po.amount_due,
      COALESCE(po.amount_waived, 0)::numeric AS amount_waived
    FROM public.payment_obligations po
    INNER JOIN public.memberships m ON m.id = po.membership_id
    WHERE m.cds_group_id = p_group_id
  ),
  alloc_totals AS (
    SELECT
      pa.obligation_id,
      COALESCE(SUM(pa.amount_allocated), 0)::numeric AS paid_amount
    FROM public.payment_allocations pa
    INNER JOIN group_obligations go ON go.id = pa.obligation_id
    GROUP BY pa.obligation_id
  ),
  ob_summary AS (
    SELECT
      go.membership_id,
      GREATEST(go.amount_due - go.amount_waived, 0)::numeric AS net_due,
      go.amount_waived,
      COALESCE(at.paid_amount, 0)::numeric AS paid_amount,
      GREATEST(go.amount_due - go.amount_waived - COALESCE(at.paid_amount, 0), 0)::numeric AS outstanding_amount
    FROM group_obligations go
    LEFT JOIN alloc_totals at ON at.obligation_id = go.id
  )
  SELECT
    COALESCE(SUM(net_due), 0)::numeric AS total_amount_due,
    COALESCE(SUM(amount_waived), 0)::numeric AS total_amount_waived,
    COALESCE(SUM(paid_amount), 0)::numeric AS total_amount_collected,
    COALESCE(SUM(outstanding_amount), 0)::numeric AS total_outstanding,
    COUNT(DISTINCT membership_id) FILTER (WHERE outstanding_amount > 0)::bigint AS members_with_outstanding_dues
  FROM ob_summary;
$$;
