-- Applied to the live database on 2026-12-14.

-- Holds the founder-focused report (step 3). Empty until that engine ships.
ALTER TABLE public.xray_results ADD COLUMN IF NOT EXISTS founder_report jsonb;

-- Supabase security checks: fixed search path, and the RLS helper is not callable over the API.
ALTER FUNCTION public.fail_timed_out_jobs() SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
