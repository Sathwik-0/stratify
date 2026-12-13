-- Adds the report queue: visitor requests first, library apps in the background.
-- Only creates new things. No existing table, column or row is changed.
--
-- To undo:
--   DROP FUNCTION public.claim_next_report(integer, integer);
--   DROP FUNCTION public.add_ai_usage(text, text, integer, integer, integer);
--   DROP TABLE public.report_queue, public.ai_usage_daily;
BEGIN;

CREATE TABLE public.report_queue (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source      text NOT NULL CHECK (source IN ('visitor', 'refresh', 'library')),
  position    integer NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  job_id      uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  attempts    integer NOT NULL DEFAULT 0,
  not_before  timestamptz,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  started_at  timestamptz,
  finished_at timestamptz
);
-- One open entry per app, so ten people asking for the same app cost one report.
CREATE UNIQUE INDEX report_queue_one_open_per_company ON public.report_queue (company_id) WHERE status IN ('queued', 'running');
CREATE INDEX report_queue_status_idx ON public.report_queue (status, created_at);
CREATE INDEX report_queue_started_idx ON public.report_queue (started_at);
CREATE INDEX report_queue_job_idx ON public.report_queue (job_id);

CREATE TABLE public.ai_usage_daily (
  day           date NOT NULL,
  model         text NOT NULL,
  source        text NOT NULL,
  calls         integer NOT NULL DEFAULT 0,
  input_tokens  bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, model, source)
);

-- Takes the next app, or returns nothing. One report runs at a time. Groq's daily limit is a
-- rolling 24 hours, so the caps count reports started in the last 24 hours.
CREATE FUNCTION public.claim_next_report(p_total_cap integer, p_library_cap integer)
RETURNS SETOF public.report_queue
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  v_total   integer;
  v_library integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('stratify.claim_next_report'));
  IF EXISTS (SELECT 1 FROM public.report_queue WHERE status = 'running') THEN RETURN; END IF;

  SELECT count(*), count(*) FILTER (WHERE source <> 'visitor') INTO v_total, v_library
  FROM public.report_queue WHERE started_at > now() - interval '24 hours';
  IF v_total >= p_total_cap THEN RETURN; END IF;

  RETURN QUERY
  UPDATE public.report_queue q
  SET status = 'running', started_at = now(), attempts = q.attempts + 1, last_error = NULL
  WHERE q.id = (
    SELECT c.id FROM public.report_queue c
    WHERE c.status = 'queued' AND (c.not_before IS NULL OR c.not_before <= now())
      AND (c.source = 'visitor' OR v_library < p_library_cap)
    ORDER BY CASE c.source WHEN 'visitor' THEN 0 WHEN 'refresh' THEN 1 ELSE 2 END, c.position, c.created_at
    LIMIT 1)
  RETURNING q.*;
END $$;

CREATE FUNCTION public.add_ai_usage(p_model text, p_source text, p_calls integer, p_input integer, p_output integer)
RETURNS void LANGUAGE sql SET search_path = ''
AS $$
  INSERT INTO public.ai_usage_daily AS u (day, model, source, calls, input_tokens, output_tokens)
  VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, p_model, p_source, p_calls, p_input, p_output)
  ON CONFLICT (day, model, source) DO UPDATE
  SET calls = u.calls + EXCLUDED.calls, input_tokens = u.input_tokens + EXCLUDED.input_tokens,
      output_tokens = u.output_tokens + EXCLUDED.output_tokens;
$$;

-- Server only, like every other table the app uses.
ALTER TABLE public.report_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.report_queue, public.ai_usage_daily FROM anon, authenticated;
GRANT ALL ON public.report_queue, public.ai_usage_daily TO service_role;
REVOKE ALL ON FUNCTION public.claim_next_report(integer, integer), public.add_ai_usage(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_report(integer, integer), public.add_ai_usage(text, text, integer, integer, integer) TO service_role;

COMMIT;
