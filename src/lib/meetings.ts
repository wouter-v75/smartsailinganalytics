// Technical meetings — the shared vocabulary between the routes and the UI.
//
// The database (migration 0111) is the authority on who may read and write a
// meeting; MEETING_ROLES is only so the app does not offer a tab the database is
// going to answer with an empty list.

export const MEETING_TOPICS = [
  ['sails', 'Sails'],
  ['rig', 'Rig'],
  ['boat', 'Boat'],
  ['systems', 'Systems'],
  ['performance', 'Performance'],
  ['other', 'Other'],
] as const

export type MeetingTopic = (typeof MEETING_TOPICS)[number][0]
const TOPIC_SET = new Set<string>(MEETING_TOPICS.map(([k]) => k))

/** Mirrors 0111's gate: coach / tl3 / team_manager, plus site admin. */
export const MEETING_ROLES = ['admin', 'team_manager', 'coach', 'tl3']
export const canUseMeetings = (role: string | null | undefined): boolean =>
  MEETING_ROLES.includes(String(role ?? ''))

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Columns a client may write on a meeting. Everything else is the server's. */
export const MEETING_WRITABLE = [
  'held_on', 'start_min', 'title', 'topics', 'tags', 'event', 'location', 'attendees',
  'notes', 'discussion', 'decisions', 'open_questions', 'transcript', 'transcript_meta',
  'sail_ids', 'rig_tune_ids',
] as const

const str = (v: unknown, max: number): string | null => {
  if (v == null) return null
  const s = String(v).trim()
  return s ? s.slice(0, max) : null
}
const strList = (v: unknown, maxItems: number, maxLen: number): string[] =>
  Array.from(new Set((Array.isArray(v) ? v : [])
    .map((x) => String(x ?? '').trim().slice(0, maxLen))
    .filter(Boolean))).slice(0, maxItems)

/** Trim, drop a leading '#', cap at 40 chars, de-duplicate ignoring case
 *  (first spelling wins), at most 30 — the 0112 constraint. */
export function cleanTags(v: unknown): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of Array.isArray(v) ? v : []) {
    const t = String(x ?? '').trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, 40).trim()
    if (!t || seen.has(t.toLowerCase())) continue
    seen.add(t.toLowerCase())
    out.push(t)
    if (out.length >= 30) break
  }
  return out
}

/**
 * Normalise a client patch into exactly the columns 0111 accepts, or an error.
 * Unknown keys are dropped; known keys are coerced so a CHECK constraint is the
 * last line of defence, not the first error the user sees.
 */
export function cleanMeetingPatch(body: Record<string, unknown>, { creating }: { creating: boolean }):
  { patch: Record<string, unknown> } | { error: string } {
  const patch: Record<string, unknown> = {}
  for (const k of MEETING_WRITABLE) {
    if (!(k in body)) continue
    const v = body[k]
    switch (k) {
      case 'held_on':
        if (typeof v !== 'string' || !DATE_RE.test(v)) return { error: 'held_on must be YYYY-MM-DD' }
        patch.held_on = v
        break
      case 'start_min': {
        if (v == null || v === '') { patch.start_min = null; break }
        const n = Math.round(Number(v))
        if (!Number.isFinite(n) || n < 0 || n > 1439) return { error: 'start_min must be 0–1439' }
        patch.start_min = n
        break
      }
      case 'title': {
        const t = str(v, 140)
        if (!t) return { error: 'a meeting needs a title' }
        patch.title = t
        break
      }
      case 'topics':
        patch.topics = strList(v, 6, 20).filter((t) => TOPIC_SET.has(t))
        break
      case 'event':
      case 'location':
        patch[k] = str(v, 80)
        break
      case 'attendees':
        patch.attendees = strList(v, 40, 80)
        break
      case 'tags':
        patch.tags = cleanTags(v)
        break
      case 'notes':
      case 'discussion':
      case 'decisions':
      case 'open_questions':
      case 'transcript':
        patch[k] = v == null ? null : String(v)
        break
      case 'transcript_meta':
        patch.transcript_meta = v && typeof v === 'object' && !Array.isArray(v) ? v : {}
        break
      case 'sail_ids':
      case 'rig_tune_ids':
        patch[k] = strList(v, 60, 36).filter((id) => UUID_RE.test(id))
        break
    }
  }
  if (creating) {
    if (!patch.held_on) return { error: 'held_on required' }
    if (!patch.title) return { error: 'a meeting needs a title' }
  }
  return { patch }
}

// ── Actions out of a summary ────────────────────────────────────────────────
// The summariser writes actions as "- <task> — owner: <who> — due: <YYYY-MM-DD>"
// (see the 'meeting' mode in debriefPrompt). They are PROPOSED, never saved on
// their own: the review panel lists them with a tick-box each, because a
// tracked action with the wrong owner is worse than a line in a note.

export interface ProposedAction { body: string; owner: string | null; due_on: string | null }

const NO_OWNER = /^(not decided|none|nobody|unassigned|tbd|n\/a|-|—)$/i

export function parseActionBullets(md: string | null | undefined): ProposedAction[] {
  if (!md) return []
  const out: ProposedAction[] = []
  for (const raw of md.split('\n')) {
    const line = raw.trim()
    if (!/^[-*•]\s+/.test(line)) continue
    let text = line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim()
    if (!text || /^nothing recorded\.?$/i.test(text)) continue
    let owner: string | null = null
    let due: string | null = null
    const ownerM = text.match(/\s*[—–-]+\s*owner:\s*([^—–]+?)(?=\s*[—–-]+\s*due:|$)/i)
    if (ownerM) {
      const o = ownerM[1].trim().replace(/[.;,]$/, '')
      owner = o && !NO_OWNER.test(o) ? o.slice(0, 80) : null
      text = text.replace(ownerM[0], '')
    }
    const dueM = text.match(/\s*[—–-]+\s*due:\s*(\S+)\s*$/i)
    if (dueM) {
      due = DATE_RE.test(dueM[1].replace(/[.;,]$/, '')) ? dueM[1].replace(/[.;,]$/, '') : null
      text = text.replace(dueM[0], '')
    }
    text = text.trim().replace(/[—–-]+\s*$/, '').trim()
    if (text) out.push({ body: text.slice(0, 600), owner, due_on: due })
  }
  return out
}
