// A meeting's tracked actions (migration 0111).
//
// POST   { actions: [{ body, owner?, due_on? }] } or one { body, owner?, due_on? }
//        → { actions }   Appended after the meeting's existing ones.
// PATCH  { id, body?, owner?, due_on?, status? } → { action }
// DELETE ?id=<actionId> → { ok }
//
// team_id / boat_id / done_at are set by the 0111 trigger from the meeting row
// and the status, so they are never taken from the client.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'
import { DATE_RE } from '@/lib/meetings'

type Params = { params: { teamId: string; boatId: string; meetingId: string } }
const COLS = 'id, body, owner, due_on, status, done_at, sort, created_at'

type ActionIn = { body?: unknown; owner?: unknown; due_on?: unknown; status?: unknown }

function clean(a: ActionIn, partial: boolean): { row: Record<string, unknown> } | { error: string } {
  const row: Record<string, unknown> = {}
  if (!partial || 'body' in a) {
    const b = String(a.body ?? '').trim().slice(0, 600)
    if (!b) return { error: 'an action needs some text' }
    row.body = b
  }
  if ('owner' in a) row.owner = String(a.owner ?? '').trim().slice(0, 80) || null
  if ('due_on' in a) {
    const d = a.due_on == null || a.due_on === '' ? null : String(a.due_on)
    if (d && !DATE_RE.test(d)) return { error: 'due_on must be YYYY-MM-DD' }
    row.due_on = d
  }
  if ('status' in a) {
    if (a.status !== 'open' && a.status !== 'done') return { error: "status is 'open' or 'done'" }
    row.status = a.status
  }
  return { row }
}

async function meetingExists(supabase: ReturnType<typeof getServerSupabase>, p: Params['params']) {
  const { data } = await supabase.from('meetings').select('id')
    .eq('id', p.meetingId).eq('team_id', p.teamId).eq('boat_id', p.boatId).maybeSingle()
  return !!data
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as { actions?: ActionIn[] } & ActionIn | null
  const list: ActionIn[] = Array.isArray(body?.actions) ? body!.actions! : body ? [body] : []
  if (!list.length) return NextResponse.json({ error: 'no actions' }, { status: 400 })
  if (list.length > 50) return NextResponse.json({ error: 'at most 50 at once' }, { status: 400 })
  if (!(await meetingExists(supabase, params))) return NextResponse.json({ error: 'not found' }, { status: 404 })

  const { data: last } = await supabase.from('meeting_actions').select('sort')
    .eq('meeting_id', params.meetingId).order('sort', { ascending: false }).limit(1).maybeSingle()
  let sort = ((last?.sort as number | undefined) ?? -1) + 1

  const rows: Record<string, unknown>[] = []
  for (const a of list) {
    const c = clean(a, false)
    if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 })
    rows.push({
      ...c.row,
      meeting_id: params.meetingId,
      // Overwritten by the trigger from the meeting row; present only because
      // the columns are NOT NULL and RLS's WITH CHECK reads them.
      team_id: params.teamId,
      boat_id: params.boatId,
      sort: sort++,
      created_by_user_id: user.id,
    })
  }
  const { data, error } = await supabase.from('meeting_actions').insert(rows).select(COLS)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ actions: data || [] })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as ({ id?: string } & ActionIn) | null
  if (!body?.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const c = clean(body, true)
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 })

  const { data, error } = await supabase.from('meeting_actions').update(c.row)
    .eq('id', body.id).eq('meeting_id', params.meetingId)
    .select(COLS).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return NextResponse.json({ action: data })
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error } = await supabase.from('meeting_actions').delete()
    .eq('id', id).eq('meeting_id', params.meetingId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
