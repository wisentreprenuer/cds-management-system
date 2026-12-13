-- =====================================================
-- 019: Correct Ohagi Obiora's state code and record
-- payments ticked in the handwritten dues registers
-- ( supabase/pictures/, Batches A1/A2/B1/B2 ) for
-- members already onboarded in Digital Literacy CDS.
--
-- Decisions confirmed by the group admin:
--   * Udo Joy Sunday ticks include November 2026.
--   * Ohagi Obiora ticks include November 2026.
--   * Ibok Glory Bernard ticks include August 2026
--     (his membership joined_on is corrected to
--     2026-08-01 and the missing August obligation is
--     generated, since Batch B1 began in August).
--   * Illegible/crossed-out book entries are skipped.
--   * Omon Ukeme Sunday's name is left as-is in the DB.
--
-- Idempotent: months already settled (paid/waived) are
-- skipped by the outstanding > 0 filter, so re-running
-- this script records nothing twice.
-- =====================================================

BEGIN;

-- 1. Correct Ohagi Obiora's state code (batch letter missing in DB).
UPDATE public.members
SET state_code = 'AB/26A/1995'
WHERE state_code = 'AB/264/1995'
RETURNING id, state_code, full_name;

-- 2. Ibok Glory Bernard: align joined_on with Batch B1 start and
--    generate his missing August 2026 monthly obligation.
UPDATE public.memberships m
SET joined_on = '2026-08-01'
FROM public.members mem, public.cds_groups g
WHERE m.member_id = mem.id
  AND g.id = m.cds_group_id
  AND mem.state_code = 'AB/26B/1601'
  AND g.name = 'Digital Literacy CDS'
  AND m.joined_on = '2026-09-17';

INSERT INTO public.payment_obligations (membership_id, due_id, billing_period, amount_due)
SELECT
  m.id,
  d.id,
  '2026-08-01',
  (
    SELECT h.amount
    FROM public.due_amount_history h
    WHERE h.due_id = d.id
      AND h.effective_from <= '2026-08-01'
    ORDER BY h.effective_from DESC
    LIMIT 1
  )
FROM public.memberships m
JOIN public.members mem ON mem.id = m.member_id
JOIN public.cds_groups g ON g.id = m.cds_group_id
JOIN public.dues d
  ON d.cds_group_id = g.id AND d.due_type = 'monthly' AND d.is_active
WHERE mem.state_code = 'AB/26B/1601'
  AND g.name = 'Digital Literacy CDS'
  AND NOT EXISTS (
    SELECT 1
    FROM public.payment_obligations po
    WHERE po.membership_id = m.id
      AND po.due_id = d.id
      AND po.billing_period = '2026-08-01'
  );

-- 3. Record one payment per member for the ticked months that are
--    still outstanding, via the same RPC the app uses.
DO $$
DECLARE
  v_group_id uuid := (SELECT id FROM public.cds_groups WHERE name = 'Digital Literacy CDS');
  v_recorded_by uuid;
  rec record;
  v_allocations jsonb;
  v_total numeric;
BEGIN
  -- Record as the Treasurer (an authorized recorder role).
  SELECT p.id
  INTO v_recorded_by
  FROM public.profiles p
  JOIN public.members mem ON mem.id = p.member_id
  JOIN public.memberships m ON m.member_id = mem.id AND m.cds_group_id = v_group_id
  JOIN public.cds_group_admins cga
    ON cga.membership_id = m.id
    AND cga.revoked_at IS NULL
    AND cga.role IN ('treasurer', 'payment_recorder')
  WHERE mem.state_code = 'AB/26B/1931'
  LIMIT 1;

  IF v_recorded_by IS NULL THEN
    RAISE EXCEPTION 'No treasurer/payment_recorder profile found to record payments';
  END IF;

  FOR rec IN
    SELECT t.state_code, t.months, m.id AS membership_id
    FROM (
      VALUES
        ('AB/26A/1995', ARRAY['2026-07-01','2026-08-01','2026-09-01','2026-10-01','2026-11-01','2026-12-01']::date[]),
        ('AB/26A/2308', ARRAY['2026-07-01','2026-08-01','2026-09-01','2026-10-01','2026-11-01']::date[]),
        ('AB/26B/1582', ARRAY['2026-08-01','2026-09-01']::date[]),
        ('AB/26B/1601', ARRAY['2026-08-01','2026-09-01','2026-10-01','2026-11-01']::date[]),
        ('AB/26B/1931', ARRAY['2026-10-01','2026-11-01','2026-12-01']::date[]),
        ('AB/26B/2311', ARRAY['2026-10-01','2026-11-01']::date[]),
        ('AB/26B/2421', ARRAY['2026-10-01']::date[]),
        ('AB/26B/2516', ARRAY['2026-10-01','2026-11-01']::date[]),
        ('AB/26B/2750', ARRAY['2026-10-01']::date[])
    ) AS t(state_code, months)
    JOIN public.members mem ON mem.state_code = t.state_code
    JOIN public.memberships m ON m.member_id = mem.id AND m.cds_group_id = v_group_id
  LOOP
    SELECT
      COALESCE(
        jsonb_agg(jsonb_build_object('obligation_id', x.id, 'amount', x.outstanding))
          FILTER (WHERE x.outstanding > 0),
        '[]'::jsonb
      ),
      COALESCE(SUM(x.outstanding) FILTER (WHERE x.outstanding > 0), 0)
    INTO v_allocations, v_total
    FROM (
      SELECT
        po.id,
        po.amount_due - po.amount_waived - COALESCE(
          (SELECT SUM(pa.amount_allocated) FROM public.payment_allocations pa WHERE pa.obligation_id = po.id),
          0
        ) AS outstanding
      FROM public.payment_obligations po
      WHERE po.membership_id = rec.membership_id
        AND po.billing_period = ANY (rec.months)
        AND po.due_id IN (
          SELECT id FROM public.dues
          WHERE cds_group_id = v_group_id AND due_type = 'monthly'
        )
    ) x;

    IF v_total > 0 THEN
      PERFORM public.record_cds_payment(
        p_group_id := v_group_id,
        p_membership_id := rec.membership_id,
        p_amount_received := v_total,
        p_payment_method := 'bank_transfer',
        p_reference := 'Handwritten dues register',
        p_notes := 'Recorded from batch dues register ticks (confirmation by group admin)',
        p_recorded_by := v_recorded_by,
        p_allocations := v_allocations
      );
      RAISE NOTICE 'Recorded % for % (% months)', v_total, rec.state_code, jsonb_array_length(v_allocations);
    ELSE
      RAISE NOTICE 'Skipped % (all listed months already settled)', rec.state_code;
    END IF;
  END LOOP;
END $$;

COMMIT;
