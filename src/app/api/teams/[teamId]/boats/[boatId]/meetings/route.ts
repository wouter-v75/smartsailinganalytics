// Technical meetings for a boat (migration 0111). Coach / TL3 / team_manager
// only — RLS answers anyone else with an empty list, which is the intended
// "nothing to see here", not an error.
//
// GET  ?q=<words>        full-text search (title, decisions, questions, notes, transcript)
//      ?topic=<topic>    one of MEETING_TOPICS
//      ?event=<name>     meetings held at that regatta; ?event=- for "between regattas"
//      ?sail=<sailId>    meetings that discussed that sail
//      ?tag=<tag>        meetings carrying that tag (0112)
//      ?date=YYYY-MM-DD  meetings held that day (the Day page's strip)
//   → { meetings: [{ id, held_on, start_min, title, topics, event, location,
//                    attendees, sail_ids, rig_tune_ids, has_transcript,
//                    decisions, open_actions, actions_total }] }
//   Newest first. The transcript itself is NOT in the list — it can be an hour
//   of text per row; fetch one meeting for it.
//
// POST { held_on, title, …MEETING_WRITABLE } → { meeting }

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { cleanMeetingPatch, DATE_RE, MEETING_TOPICS } from '@/lib/meetings'

const LIST_COLS =
  'id, held_on, start_min, title, topics, tags, event, location, attendees, sail_ids, rig_tune_ids, ' +
  'decisions, transcript_meta, updated_at, meeting_actions(status)'

type Params = { params: { teamId: string; boatId: string } }

export async function GET(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  let q = supabase
    .from('meetings')
    .select(LIST_COLS)
    .eq('team_id', params.teamId)
    .eq('boat_id', params.boatId)

  const words = (sp.get('q') || '').trim()
  if (words) q = q.textSearch('search', words, { type: 'websearch', config: 'english' })

  const topic = sp.get('topic')
  if (topic && MEETING_TOPICS.some(([k]) => k === topic)) q = q.contains('topics', [topic])

  const event = sp.get('event')
  if (event === '-') q = q.is('event', null)
  else if (event) q = q.eq('event', event)

  const sail = sp.get('sail')
  if (sail) q = q.contains('sail_ids', [sail])

  const tag = sp.get('tag')
  if (tag) q = q.contains('tags', [tag])

  const date = sp.get('date')
  if (date) {
    if (!DATE_RE.test(date)) return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 })
    q = q.eq('held_on', date)
  }

  const { data, error } = await q
    .order('held_on', { ascending: false })
    .order('start_min', { ascending: false, nullsFirst: false })
    .limit(300)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const meetings = ((data || []) as unknown as Array<Record<string, unknown>>).map((m) => {
    const acts = (m.meeting_actions as Array<{ status: string }> | null) || []
    const meta = (m.transcript_meta as Record<string, unknown> | null) || {}
    const { meeting_actions: _a, transcript_meta: _t, ...rest } = m
    return {
      ...rest,
      has_transcript: !!meta.processed_at,
      actions_total: acts.length,
      open_actions: acts.filter((a) => a.status === 'open').length,
    }
  })
  return NextResponse.json({ meetings })
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'json body required' }, { status: 400 })
  const cleaned = cleanMeetingPatch(body, { creating: true })
  if ('error' in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 })

  const { data, error } = await supabase
    .from('meetings')
    .insert({
      ...cleaned.patch,
      team_id: params.teamId,
      boat_id: params.boatId,
      created_by_user_id: user.id,
    })
    .select('*')
    .single()
  // RLS refusal on insert arrives as a 42501 / "row-level security" message.
  if (error) {
    const denied = /row-level security|42501/i.test(`${error.code} ${error.message}`)
    return NextResponse.json(
      { error: denied ? 'meetings are for coach, TL3 and team manager' : error.message },
      { status: denied ? 403 : 500 },
    )
  }
  return NextResponse.json({ meeting: { ...data, search: undefined } })
}
