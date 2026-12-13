import { supabaseAdmin } from '@/lib/supabase-admin'

/** Adds one AI call to today's totals. Accounting must never break a report, so errors are only logged. */
export async function recordDailyUsage(source: string, model: string, input: number, output: number): Promise<void> {
  const { error } = await supabaseAdmin.rpc('add_ai_usage', { p_model: model, p_source: source, p_calls: 1, p_input: input, p_output: output })
  if (error) console.error('[usage]', error.message)
}
