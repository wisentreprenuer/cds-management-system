-- =====================================================
-- Drop the stray prototype table public."Members"
-- (capital M — distinct from the real lowercase
-- "members" table used by the app).
--
-- Verified before dropping:
--   * 0 rows
--   * no foreign-key constraints in either direction
--   * no dependent views
--   * no application code references it
-- CASCADE is deliberately omitted so the drop fails
-- safely if anything ever comes to depend on it.
-- =====================================================

DROP TABLE IF EXISTS public."Members";
