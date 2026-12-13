-- The only column the code writes that the live database does not have.
-- Adds an empty, nullable column. No existing data changes.
ALTER TABLE public.xray_results
  ADD COLUMN IF NOT EXISTS canonical_entity_id text;

NOTIFY pgrst, 'reload schema';
