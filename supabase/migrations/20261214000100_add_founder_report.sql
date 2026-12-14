-- Adds one empty column for the new founder report.
-- No existing column, row or report is changed. Old reports keep working.
--
-- To undo:
--   ALTER TABLE public.xray_results DROP COLUMN founder_report;
ALTER TABLE public.xray_results ADD COLUMN founder_report jsonb;
