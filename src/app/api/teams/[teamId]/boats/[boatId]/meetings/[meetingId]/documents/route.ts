// A meeting's attachments — sail photos, a designer's PDF, a whiteboard shot.
// The browser uploads straight to Bunny Storage (uploadBlobToStorage) under
// meetings/<meetingId>/…, then registers the object here. Same contract as the
// debrief card's documents route.
//
// POST   { name, key, thumb_key?, bytes?, content_type? } → { document }
// DELETE { key } → { ok }  (the Bunny object is left in place, as for debriefs)
//
// The key must sit under this meeting's own prefix, so a record cannot point at
// some other team's file and have this route sign it.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'

type Params = { params: { teamId: string; boatId: string; meetingId: string } }

async function load(supabase: ReturnType<typeof getServerSupabase>, p: Params['params']) {
  const { data } = await supabase
    .from('meetings')
    .select('id, documents')
    .eq('id', p.meetingId).eq('team_id', p.teamId).eq('boat_id', p.boatId)
    .maybeSingle()
  if (!data) return null
  return { id: data.id as string, documents: Array.isArray(data.documents) ? (data.documents as unknown[]) : [] }
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as
    | { name?: string; key?: string; thumb_key?: string; bytes?: number; content_type?: string }
    | null
  if (!body?.key || !body?.name) return NextResponse.json({ error: 'name and key required' }, { status: 400 })
  const prefix = `meetings/${params.meetingId}/`
  if (!body.key.startsWith(prefix) || (body.thumb_key && !body.thumb_key.startsWith(prefix))) {
    return NextResponse.json({ error: 'key outside this meeting' }, { status: 400 })
  }

  const m = await load(supabase, params)
  if (!m) return NextResponse.json({ error: 'not found' }, { status: 404 })

  const doc = {
    key: body.key,
    thumb_key: typeof body.thumb_key === 'string' ? body.thumb_key : null,
    name: String(body.name).slice(0, 200),
    bytes: typeof body.bytes === 'number' ? body.bytes : null,
    content_type: body.content_type || null,
    uploaded_at: new Date().toISOString(),
    uploaded_by: user.id,
  }
  const { error } = await supabase.from('meetings').update({ documents: [...m.documents, doc] }).eq('id', m.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ document: doc })
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as { key?: string } | null
  if (!body?.key) return NextResponse.json({ error: 'key required' }, { status: 400 })
  const m = await load(supabase, params)
  if (!m) return NextResponse.json({ ok: true })
  const next = m.documents.filter((d) => (d as { key?: string }).key !== body.key)
  const { error } = await supabase.from('meetings').update({ documents: next }).eq('id', m.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
