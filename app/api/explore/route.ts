import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { cardsWithReports } from '@/lib/explore'

export async function GET() {
  const [cards, reports] = await Promise.all([
    supabaseAdmin
      .from('explore_cards')
      .select('*, companies(slug, name, category)')
      .order('last_updated', { ascending: false }),
    supabaseAdmin.from('xray_results').select('company_id'),
  ])
  const error = cards.error ?? reports.error
  if (error) {
    console.error('[explore]', error.message)
    return Response.json({ cards: [], error: 'Could not load reports.' }, { status: 500 })
  }
  return Response.json({ cards: cardsWithReports(cards.data ?? [], (reports.data ?? []).map(r => r.company_id)) })
}

export async function POST(req: NextRequest) {
  const { company_name } = await req.json()
  if (!company_name?.trim()) return Response.json({ error: 'Name required' }, { status: 400 })
  await supabaseAdmin
    .from('company_requests')
    .insert({ company_name: company_name.trim() })
    .select()
  return Response.json({ ok: true })
}
