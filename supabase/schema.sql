-- Full Stratify database schema as of 2026-12-13, with every file in supabase/migrations applied.
-- Use it to recreate the database in a NEW, EMPTY Supabase project (SQL editor, run once).
-- Do not run it on the existing project, and do not run the migrations after it.
--
-- Access model: the server uses the service role for everything. Row level security is on for
-- every table and there are no policies, so the public (anon) key can read and write nothing.

BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

-- Tables
CREATE TABLE public.clusters (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  cluster_name text NOT NULL,
  percentage numeric,
  summary text,
  signal_types text[],
  created_at timestamp without time zone DEFAULT now(),
  retrieval_priority numeric DEFAULT 0.5,
  revenue_impact_score numeric DEFAULT 0.5,
  effective_weight numeric DEFAULT 0.5,
  evidence_count integer DEFAULT 0,
  business_implication text,
  trend text DEFAULT 'unknown'::text,
  confidence numeric DEFAULT 0.7
);

CREATE TABLE public.companies (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  category text,
  app_id_android text,
  app_id_ios text,
  description text,
  logo_url text,
  last_analyzed_at timestamp without time zone,
  created_at timestamp without time zone DEFAULT now(),
  is_custom boolean DEFAULT false
);

CREATE TABLE public.company_requests (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_name text NOT NULL,
  requested_by_ip text,
  vote_count integer DEFAULT 1,
  status text DEFAULT 'pending'::text,
  created_at timestamp without time zone DEFAULT now(),
  admin_approved boolean DEFAULT false,
  admin_notes text,
  approved_at timestamp without time zone,
  requester_email text
);

CREATE TABLE public.compare_cache (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_a_id uuid,
  company_b_id uuid,
  result jsonb,
  created_at timestamp without time zone DEFAULT now(),
  expires_at timestamp without time zone DEFAULT (now() + '3 days'::interval)
);

CREATE TABLE public.entity_aliases (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  canonical_entity_id text NOT NULL,
  alias text NOT NULL,
  alias_type text DEFAULT 'name'::text,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.explore_cards (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  hook_line text NOT NULL,
  sub_line text,
  category text,
  confidence_score numeric,
  view_count integer DEFAULT 0,
  click_through_rate numeric DEFAULT 0,
  last_updated timestamp without time zone DEFAULT now()
);

CREATE TABLE public.forward_signals (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  signal_category text NOT NULL,
  raw_signal text NOT NULL,
  interpretation text NOT NULL,
  confidence numeric DEFAULT 0.5,
  source text NOT NULL,
  detected_at timestamp without time zone DEFAULT now()
);

CREATE TABLE public.jobs (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  status text DEFAULT 'pending'::text,
  apify_run_id text,
  current_step text,
  error_message text,
  created_at timestamp without time zone DEFAULT now(),
  completed_at timestamp without time zone,
  timeout_at timestamp without time zone DEFAULT (now() + '00:10:00'::interval),
  review_count integer DEFAULT 0,
  sources_completed text[] DEFAULT '{}'::text[],
  progress_percent integer DEFAULT 0,
  metadata jsonb
);

CREATE TABLE public.prediction_outcomes (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  xray_result_id uuid,
  predicted_event text NOT NULL,
  generated_at timestamp with time zone DEFAULT now(),
  target_timeframe text,
  resolved_at timestamp with time zone,
  outcome text DEFAULT 'pending'::text,
  verification_note text,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.quality_gate_logs (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  job_id uuid,
  company_id uuid,
  violations text[],
  regenerated boolean DEFAULT false,
  final_score numeric,
  checked_at timestamp without time zone DEFAULT now()
);

CREATE TABLE public.rate_limits (
  ip text NOT NULL,
  endpoint text DEFAULT 'default'::text NOT NULL,
  count integer DEFAULT 0 NOT NULL,
  window_start timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.raw_data (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  source text NOT NULL,
  content text NOT NULL,
  rating numeric,
  url text,
  collected_at timestamp without time zone DEFAULT now(),
  content_hash text GENERATED ALWAYS AS (md5(content)) STORED
);

CREATE TABLE public.signals (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  signal_type text NOT NULL,
  text text NOT NULL,
  source text,
  confidence numeric DEFAULT 0.5,
  created_at timestamp without time zone DEFAULT now(),
  canonical_signal_id text,
  revenue_impact_score numeric DEFAULT 0.5,
  volatility_score numeric DEFAULT 0.5,
  persistence_score numeric DEFAULT 0.5,
  effective_weight numeric DEFAULT 0.5
);

CREATE TABLE public.telemetry_events (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  job_id uuid,
  event_type text NOT NULL,
  pass_name text NOT NULL,
  latency_ms integer,
  token_estimate integer,
  error_message text,
  occurred_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.temporal_signals (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  signal_id text NOT NULL,
  data_points jsonb DEFAULT '[]'::jsonb NOT NULL,
  trend_direction text DEFAULT 'stable'::text,
  acceleration numeric DEFAULT 0,
  last_updated_at timestamp with time zone DEFAULT now(),
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.xray_lenses (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  xray_result_id uuid,
  lens_type text NOT NULL,
  content jsonb NOT NULL,
  created_at timestamp without time zone DEFAULT now()
);

CREATE TABLE public.xray_results (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  company_id uuid,
  one_line_insight text,
  money_engine jsonb,
  retention_architecture jsonb,
  moat_analysis jsonb,
  demand_quality jsonb,
  failure_surface jsonb,
  strategic_opportunity jsonb,
  confidence_score numeric,
  review_count integer,
  source_count integer,
  data_sources text[],
  cache_status text DEFAULT 'fresh'::text,
  created_at timestamp without time zone DEFAULT now(),
  pipeline_version text DEFAULT 'v1'::text,
  so_what_founder jsonb,
  so_what_investor jsonb,
  so_what_employee jsonb,
  decision_prompt text,
  forward_signals jsonb,
  competitive_context jsonb,
  quality_gate_passed boolean DEFAULT false,
  banned_phrase_violations text[] DEFAULT '{}'::text[],
  explore_card_insight text,
  confidence_breakdown jsonb,
  core_narrative text,
  prompt_version text,
  schema_version text DEFAULT 'intelligence-v1'::text,
  generated_by jsonb,
  retrieval_context_hash text,
  prompt_input_hash text,
  signal_canonical_ids text[],
  evidence_refs jsonb DEFAULT '[]'::jsonb,
  contradictions jsonb DEFAULT '[]'::jsonb,
  unknown_areas jsonb DEFAULT '[]'::jsonb,
  missing_critical_signals text[],
  investor_readiness jsonb,
  ceo_playbook jsonb,
  investment_analysis jsonb,
  delta_analysis jsonb,
  horizon_risks jsonb,
  confidence_level text DEFAULT 'moderate'::text,
  confidence_explanation jsonb,
  meta_confidence jsonb,
  harmonization_passed boolean DEFAULT true,
  harmonization_issues text[],
  poisoning_detected boolean DEFAULT false,
  poisoning_signals text[],
  generated_at timestamp with time zone DEFAULT now(),
  cluster_weights jsonb,
  temporal_signals jsonb DEFAULT '[]'::jsonb,
  revenue_impact_scores jsonb,
  zod_validation_passed boolean DEFAULT true,
  zod_errors text[],
  eval_summary jsonb,
  founder_report jsonb,
  canonical_entity_id text
);

COMMENT ON COLUMN public.raw_data.source IS 'play_store | app_store | reddit | news | job_postings';
COMMENT ON COLUMN public.xray_results.confidence_breakdown IS '{review_count_score, source_count_score, cluster_distinct_score, 
  signal_variety_score, news_present_score, quality_gate_score, 
  freshness_score, total}';

-- Keys and rules
ALTER TABLE public.clusters ADD CONSTRAINT clusters_pkey PRIMARY KEY (id);
ALTER TABLE public.companies ADD CONSTRAINT companies_pkey PRIMARY KEY (id);
ALTER TABLE public.companies ADD CONSTRAINT companies_slug_key UNIQUE (slug);
ALTER TABLE public.company_requests ADD CONSTRAINT company_requests_pkey PRIMARY KEY (id);
ALTER TABLE public.compare_cache ADD CONSTRAINT compare_cache_pkey PRIMARY KEY (id);
ALTER TABLE public.entity_aliases ADD CONSTRAINT entity_aliases_company_id_alias_key UNIQUE (company_id, alias);
ALTER TABLE public.entity_aliases ADD CONSTRAINT entity_aliases_pkey PRIMARY KEY (id);
ALTER TABLE public.explore_cards ADD CONSTRAINT explore_cards_company_id_key UNIQUE (company_id);
ALTER TABLE public.explore_cards ADD CONSTRAINT explore_cards_pkey PRIMARY KEY (id);
ALTER TABLE public.forward_signals ADD CONSTRAINT forward_signals_pkey PRIMARY KEY (id);
ALTER TABLE public.jobs ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);
ALTER TABLE public.prediction_outcomes ADD CONSTRAINT prediction_outcomes_outcome_check CHECK ((outcome = ANY (ARRAY['correct'::text, 'incorrect'::text, 'partially_correct'::text, 'pending'::text])));
ALTER TABLE public.prediction_outcomes ADD CONSTRAINT prediction_outcomes_pkey PRIMARY KEY (id);
ALTER TABLE public.quality_gate_logs ADD CONSTRAINT quality_gate_logs_pkey PRIMARY KEY (id);
ALTER TABLE public.rate_limits ADD CONSTRAINT rate_limits_pkey PRIMARY KEY (ip, endpoint);
ALTER TABLE public.raw_data ADD CONSTRAINT raw_data_pkey PRIMARY KEY (id);
ALTER TABLE public.signals ADD CONSTRAINT signals_pkey PRIMARY KEY (id);
ALTER TABLE public.telemetry_events ADD CONSTRAINT telemetry_events_pkey PRIMARY KEY (id);
ALTER TABLE public.temporal_signals ADD CONSTRAINT temporal_signals_company_id_signal_id_key UNIQUE (company_id, signal_id);
ALTER TABLE public.temporal_signals ADD CONSTRAINT temporal_signals_pkey PRIMARY KEY (id);
ALTER TABLE public.xray_lenses ADD CONSTRAINT xray_lenses_pkey PRIMARY KEY (id);
ALTER TABLE public.xray_results ADD CONSTRAINT xray_results_pkey PRIMARY KEY (id);
ALTER TABLE public.clusters ADD CONSTRAINT clusters_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.compare_cache ADD CONSTRAINT compare_cache_company_a_id_fkey FOREIGN KEY (company_a_id) REFERENCES companies(id);
ALTER TABLE public.compare_cache ADD CONSTRAINT compare_cache_company_b_id_fkey FOREIGN KEY (company_b_id) REFERENCES companies(id);
ALTER TABLE public.entity_aliases ADD CONSTRAINT entity_aliases_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE public.explore_cards ADD CONSTRAINT explore_cards_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.forward_signals ADD CONSTRAINT forward_signals_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.prediction_outcomes ADD CONSTRAINT prediction_outcomes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE public.prediction_outcomes ADD CONSTRAINT prediction_outcomes_xray_result_id_fkey FOREIGN KEY (xray_result_id) REFERENCES xray_results(id);
ALTER TABLE public.quality_gate_logs ADD CONSTRAINT quality_gate_logs_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE public.quality_gate_logs ADD CONSTRAINT quality_gate_logs_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE;
ALTER TABLE public.raw_data ADD CONSTRAINT raw_data_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.signals ADD CONSTRAINT signals_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE public.telemetry_events ADD CONSTRAINT telemetry_events_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE public.telemetry_events ADD CONSTRAINT telemetry_events_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.temporal_signals ADD CONSTRAINT temporal_signals_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
ALTER TABLE public.xray_lenses ADD CONSTRAINT xray_lenses_xray_result_id_fkey FOREIGN KEY (xray_result_id) REFERENCES xray_results(id) ON DELETE CASCADE;
ALTER TABLE public.xray_results ADD CONSTRAINT xray_results_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;

-- Indexes
CREATE INDEX idx_clusters_company ON public.clusters USING btree (company_id);
CREATE UNIQUE INDEX idx_requests_dedup ON public.company_requests USING btree (lower(company_name));
CREATE INDEX idx_compare_companies ON public.compare_cache USING btree (company_a_id, company_b_id);
CREATE INDEX idx_compare_expires ON public.compare_cache USING btree (expires_at);
CREATE INDEX idx_explore_cards_company ON public.explore_cards USING btree (company_id);
CREATE INDEX idx_forward_signals_company ON public.forward_signals USING btree (company_id);
CREATE INDEX idx_jobs_company ON public.jobs USING btree (company_id);
CREATE INDEX idx_jobs_status ON public.jobs USING btree (status);
CREATE INDEX idx_prediction_outcomes_company ON public.prediction_outcomes USING btree (company_id, outcome);
CREATE INDEX rate_limits_window_idx ON public.rate_limits USING btree (window_start);
CREATE INDEX idx_raw_data_company ON public.raw_data USING btree (company_id);
CREATE UNIQUE INDEX idx_raw_data_dedup ON public.raw_data USING btree (company_id, source, content_hash);
CREATE INDEX idx_raw_data_source ON public.raw_data USING btree (source);
CREATE INDEX idx_signals_canonical_id ON public.signals USING btree (canonical_signal_id);
CREATE INDEX idx_signals_company ON public.signals USING btree (company_id);
CREATE INDEX idx_signals_company_time ON public.signals USING btree (company_id, created_at DESC);
CREATE INDEX idx_signals_type ON public.signals USING btree (signal_type);
CREATE INDEX idx_telemetry_events_job ON public.telemetry_events USING btree (job_id, occurred_at DESC);
CREATE INDEX idx_temporal_signals_company ON public.temporal_signals USING btree (company_id, signal_id);
CREATE UNIQUE INDEX idx_lens_unique ON public.xray_lenses USING btree (xray_result_id, lens_type);
CREATE INDEX idx_xray_company ON public.xray_results USING btree (company_id);
CREATE INDEX idx_xray_eval_summary ON public.xray_results USING gin (eval_summary);
CREATE UNIQUE INDEX idx_xray_one_per_company ON public.xray_results USING btree (company_id);
CREATE INDEX idx_xray_results_company_generated ON public.xray_results USING btree (company_id, generated_at DESC);
CREATE INDEX idx_xray_results_confidence_level ON public.xray_results USING btree (confidence_level);
CREATE INDEX idx_xray_results_schema_version ON public.xray_results USING btree (schema_version);

-- Views
CREATE VIEW public.fresh_xray_results AS
 SELECT id,
    company_id,
    one_line_insight,
    money_engine,
    retention_architecture,
    moat_analysis,
    demand_quality,
    failure_surface,
    strategic_opportunity,
    confidence_score,
    review_count,
    source_count,
    data_sources,
    cache_status,
    created_at
   FROM xray_results
  WHERE (created_at > (now() - '7 days'::interval))
  ORDER BY created_at DESC;

-- Functions
CREATE OR REPLACE FUNCTION public.fail_timed_out_jobs()
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  UPDATE jobs 
  SET status = 'failed', 
      error_message = 'Job timed out after 10 minutes'
  WHERE status IN ('pending', 'scraping', 'classifying', 'analyzing')
  AND timeout_at < NOW();
$function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

-- Only the event trigger runs this; nobody may call it over the API.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- New tables in public get row level security automatically.
CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION public.rls_auto_enable();

-- Row level security
ALTER TABLE public.clusters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compare_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entity_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.explore_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forward_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prediction_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quality_gate_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.raw_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temporal_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xray_lenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xray_results ENABLE ROW LEVEL SECURITY;

-- Access
GRANT ALL ON public.clusters, public.companies, public.company_requests, public.compare_cache, public.entity_aliases, public.explore_cards, public.forward_signals, public.fresh_xray_results, public.jobs, public.prediction_outcomes, public.quality_gate_logs, public.rate_limits, public.raw_data, public.signals, public.telemetry_events, public.temporal_signals, public.xray_lenses, public.xray_results TO service_role;
GRANT ALL ON public.entity_aliases, public.explore_cards, public.forward_signals, public.prediction_outcomes, public.quality_gate_logs, public.rate_limits, public.telemetry_events, public.temporal_signals, public.xray_lenses TO anon, authenticated;
REVOKE ALL ON public.clusters, public.companies, public.company_requests, public.compare_cache, public.fresh_xray_results, public.jobs, public.raw_data, public.signals, public.xray_results FROM anon, authenticated;

-- Realtime (no longer used by the app; kept to match the live project)
ALTER PUBLICATION supabase_realtime ADD TABLE public.jobs, public.explore_cards;

-- Report queue and daily AI usage (20261213000400_add_report_queue.sql)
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
