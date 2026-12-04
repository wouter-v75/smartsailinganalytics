// Every action across a boat's meetings — the list the team works from.
//
// GET ?status=open (default) | done | all
//   → { actions: [{ id, body, owner, due_on, status, done_at, meeting:{ id, title, held_on, event } }] }
//   Open ones ordered by due date (undated last), then by meeting date.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'

type Params = { params: { teamId: string; boatId: string } }

export async function GET(req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const status = req.nextUrl.searchParams.get('status') || 'open'
  let q = supabase
    .from('meeting_actions')
    .select('id, body, owner, due_on, status, done_at, sort, meeting:meetings(id, title, held_on, event)')
    .eq('team_id', params.teamId)
    .eq('boat_id', params.boatId)
  if (status === 'open' || status === 'done') q = q.eq('status', status)

  const { data, error } = status === 'done'
    ? await q.order('done_at', { ascending: false }).limit(300)
    : await q.order('due_on', { ascending: true, nullsFirst: false }).limit(500)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ actions: data || [] })
}
