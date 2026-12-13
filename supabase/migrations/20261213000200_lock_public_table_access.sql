-- Security fix: these 8 tables can be read and written by anyone holding the public
-- (anon) key, which ships in the website's JavaScript.
--
-- The app reads and writes all of them on the server with the service role, which is not
-- affected. The one browser use is the live "jobs" listener on the progress page, which is
-- only a backup for polling.
--
-- No rows, columns or policies are dropped. To undo for one table:
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.<table> TO anon, authenticated;
--   ALTER TABLE public.<table> DISABLE ROW LEVEL SECURITY;
BEGIN;

ALTER TABLE public.companies        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xray_results     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_cache    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.raw_data         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signals          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clusters         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_requests ENABLE ROW LEVEL SECURITY;

-- Also remove the grants, so a leftover "allow everyone" policy cannot reopen a table.
REVOKE ALL ON
  public.companies, public.jobs, public.xray_results, public.compare_cache,
  public.raw_data, public.signals, public.clusters, public.company_requests
FROM anon, authenticated;

COMMIT;
