// Suggestions for a meeting page: the tags already in use on this boat's
// meetings (also the list's tag filter), and the CREW LIST for attendees.
//
// GET → { tags: [{ tag, count }], crew: [name] }
//   tags most-used first; crew alphabetical.
//
// Attendee suggestions are the crew list ONLY — the team's active, non-guest
// SSA members on this boat, via meeting_crew_names() (0113). Not the debrief
// glossary, which carries rival crew and suppliers so the recogniser spells
// them right, and not past attendees, which would re-offer any one-off visitor
// for ever. Outside people are still typed in by hand.
//
// Read under RLS, so it is empty for anyone outside 0111's gate.

import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabase } from '@/lib/supabase/server'

type Params = { params: { teamId: string; boatId: string } }

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = getServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauth' }, { status: 401 })

  const [{ data, error }, crewRes] = await Promise.all([
    supabase.from('meetings')
    .select('tags')
    .eq('team_id', params.teamId)
    .eq('boat_id', params.boatId)
    .limit(2000),
    supabase.rpc('meeting_crew_names', { p_team_id: params.teamId, p_boat_id: params.boatId }),
  ])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Case-insensitive counting; the most common spelling is the one shown.
  const tagCount = new Map<string, { tag: string; count: number; spellings: Map<string, number> }>()
  for (const row of (data || []) as Array<{ tags: string[] | null }>) {
    for (const t of row.tags || []) {
      const k = t.toLowerCase()
      const e = tagCount.get(k) || { tag: t, count: 0, spellings: new Map() }
      e.count++
      e.spellings.set(t, (e.spellings.get(t) || 0) + 1)
      tagCount.set(k, e)
    }
  }
  const tags = Array.from(tagCount.values())
    .map((e) => ({ tag: Array.from(e.spellings.entries()).sort((a, b) => b[1] - a[1])[0][0], count: e.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  // No crew list (0113 not run yet, or the gate refused) is an empty list, not
  // a failure: the tags are still worth returning and names can still be typed.
  const crew = crewRes.error
    ? []
    : Array.from(new Set(((crewRes.data || []) as Array<{ name: string }>).map((r) => r.name).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b))
  return NextResponse.json({ tags, crew })
}
