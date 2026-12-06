-- Prevent duplicate CDS group names (case-insensitive, trimmed) within the same LGA.
CREATE UNIQUE INDEX IF NOT EXISTS unique_cds_group_per_lga
ON public.cds_groups (lga_id, LOWER(TRIM(name)));
