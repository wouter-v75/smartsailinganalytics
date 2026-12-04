// The words already in use on this boat's meetings — for suggestions and the
// list's tag filter.
//
// GET → { tags: [{ tag, count }], attendees: [name] }
//   tags most-used first; attendees alphabetical. Attendee names are returned
//   too because the people who come to technical meetings are mostly NOT in the
//   crew list — the sailmaker, the designer — and typing their names afresh
//   every time is how one person becomes three spellings.
//
// Read under RLS, so it is empty for anyone outside 0111's gate.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'

type Params = { params: { teamId: string; boatId: string } }

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const { data, error } = await supabase
    .from('meetings')
    .select('tags, attendees')
    .eq('team_id', params.teamId)
    .eq('boat_id', params.boatId)
    .limit(2000)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Case-insensitive counting; the most common spelling is the one shown.
  const tagCount = new Map<string, { tag: string; count: number; spellings: Map<string, number> }>()
  const people = new Map<string, string>()
  for (const row of (data || []) as Array<{ tags: string[] | null; attendees: string[] | null }>) {
    for (const t of row.tags || []) {
      const k = t.toLowerCase()
      const e = tagCount.get(k) || { tag: t, count: 0, spellings: new Map() }
      e.count++
      e.spellings.set(t, (e.spellings.get(t) || 0) + 1)
      tagCount.set(k, e)
    }
    for (const a of row.attendees || []) {
      const k = a.toLowerCase()
      if (!people.has(k)) people.set(k, a)
    }
  }
  const tags = Array.from(tagCount.values())
    .map((e) => ({ tag: Array.from(e.spellings.entries()).sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  const attendees = Array.from(people.values()).sort((a, b) => a.localeCompare(b))
  return NextResponse.json({ tags, attendees })
}
