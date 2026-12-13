-- =====================================================
-- 020: Add NYSC batch to members.
--
-- Batch values: A1, A2, B1, B2, C1, C2.
-- The batch LETTER is encoded in the State Code
-- (e.g. AB/26A/0556 -> A), but the stream number (1/2)
-- is not, so it is captured at registration and
-- validated against the State Code letter in the
-- service layer (memberService.validateMemberBatch).
--
-- Existing members keep batch = NULL ("unassigned")
-- until their stream is confirmed via Edit Member;
-- the letter can be derived but the stream cannot be
-- guessed.
-- =====================================================

ALTER TABLE public.members
ADD COLUMN IF NOT EXISTS batch TEXT
CHECK (batch IS NULL OR batch IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2'));

CREATE INDEX IF NOT EXISTS members_batch_idx
ON public.members (batch)
WHERE batch IS NOT NULL;
