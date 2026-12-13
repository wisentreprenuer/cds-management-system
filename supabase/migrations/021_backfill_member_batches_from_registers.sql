-- =====================================================
-- 021: Backfill batch/stream for already-onboarded
-- Digital Literacy CDS members from the handwritten
-- dues registers (supabase/pictures/, 2026 Batch A1,
-- A2, B1 and B2 pages).
--
-- Each register page is a single batch+stream, so the
-- classification is exact (matched by State Code serial
-- + name), not guessed:
--   Batch A1 page: 8 onboarded members
--   Batch A2 page: 5 onboarded members
--   Batch B1 page: 3 onboarded members
--   Batch B2 page: 7 onboarded members
-- Total classified: 23 of 24 onboarded members.
--
-- NOT classified: Otobo Victory Chiagozie (AB/26B/2628)
-- does not appear in any register page — his batch
-- letter (B) is known from the State Code but the
-- stream is not, so he stays batch = NULL
-- ("unassigned") until confirmed via Edit Member.
--
-- Idempotent: only rows currently batch IS NULL are
-- updated, so re-running changes nothing.
-- =====================================================

BEGIN;

UPDATE public.members m
SET batch = v.batch
FROM (
  VALUES
    -- Batch A1 (register page 1)
    ('AB/26A/0009', 'A1'),
    ('AB/26A/1611', 'A1'),
    ('AB/26A/0925', 'A1'),
    ('AB/26A/0968', 'A1'),
    ('AB/26A/0660', 'A1'),
    ('AB/26A/0556', 'A1'),
    ('AB/26A/1542', 'A1'),
    ('AB/26A/1748', 'A1'),
    -- Batch A2 (register page 2)
    ('AB/26A/2033', 'A2'),
    ('AB/26A/1896', 'A2'),
    ('AB/26A/2308', 'A2'),
    ('AB/26A/1995', 'A2'),
    ('AB/26A/4223', 'A2'),
    -- Batch B1 (register page 3)
    ('AB/26B/1582', 'B1'),
    ('AB/26B/1601', 'B1'),
    ('AB/26B1/0552', 'B1'),
    -- Batch B2 (register page 4)
    ('AB/26B/1931', 'B2'),
    ('AB/26B/1852', 'B2'),
    ('AB/26B/2252', 'B2'),
    ('AB/26B/2311', 'B2'),
    ('AB/26B/2421', 'B2'),
    ('AB/26B/2516', 'B2'),
    ('AB/26B/2750', 'B2')
) AS v(state_code, batch)
WHERE m.state_code = v.state_code
  AND m.batch IS NULL
RETURNING m.state_code, m.full_name, m.batch;

COMMIT;
