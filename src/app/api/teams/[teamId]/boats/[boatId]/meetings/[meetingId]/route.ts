// One technical meeting (migration 0111).
//
// GET    → { meeting: {…all columns, documents:[{…, url, thumb_url}]}, actions:[…] }
//          Document URLs are Bunny-signed for an hour, as on the debrief card.
// PATCH  { …MEETING_WRITABLE } → { meeting }
// DELETE → { ok } — actions go with it (ON DELETE CASCADE). Attachment objects
//          are left in Bunny Storage, as debrief documents are; cleanup is the
//          storage-audit's job, not a delete button's.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { cleanMeetingPatch } from '@/lib/meetings'
import { signMeetingDocs } from '@/lib/meetingDocs'

type Params = { params: { teamId: string; boatId: string; meetingId: string } }

const COLS =
  'id, team_id, boat_id, held_on, start_min, title, topics, tags, event, location, attendees, ' +
  'notes, discussion, decisions, open_questions, transcript, transcript_meta, documents, ' +
  'sail_ids, rig_tune_ids, created_by_user_id, created_at, updated_at'

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const [m, a] = await Promise.all([
    supabase.from('meetings').select(COLS)
      .eq('id', params.meetingId).eq('team_id', params.teamId).eq('boat_id', params.boatId)
      .maybeSingle(),
    supabase.from('meeting_actions')
      .select('id, body, owner, due_on, status, done_at, sort, created_at')
      .eq('meeting_id', params.meetingId)
      .order('sort').order('created_at'),
  ])
  if (m.error) return NextResponse.json({ error: m.error.message }, { status: 500 })
  if (!m.data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const row = m.data as unknown as Record<string, unknown>
  return NextResponse.json({
    meeting: { ...row, documents: signMeetingDocs(row.documents) },
    actions: a.data || [],
  })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'json body required' }, { status: 400 })
  const cleaned = cleanMeetingPatch(body, { creating: false })
  if ('error' in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 })
  if (!Object.keys(cleaned.patch).length) return NextResponse.json({ ok: true })

  const { data, error } = await supabase
    .from('meetings')
    .update(cleaned.patch)
    .eq('id', params.meetingId).eq('team_id', params.teamId).eq('boat_id', params.boatId)
    .select(COLS)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // RLS hides a row you may not update, so "not yours" and "gone" look the same.
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const row = data as unknown as Record<string, unknown>
  return NextResponse.json({ meeting: { ...row, documents: signMeetingDocs(row.documents) } })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const { error } = await supabase
    .from('meetings')
    .delete()
    .eq('id', params.meetingId).eq('team_id', params.teamId).eq('boat_id', params.boatId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
