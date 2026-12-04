import { describe, expect, it } from 'vitest'
import { canUseMeetings, cleanMeetingPatch, cleanTags, parseActionBullets } from '../meetings'
import { MODES } from '../debriefPrompt'

describe('parseActionBullets', () => {
  it('reads the shape the meeting prompt asks for', () => {
    const md = [
      '- Re-cut the J2 leech, 15 mm off the top batten — owner: North Sails — due: 2027-01-15',
      '- Measure forestay length at the dock — owner: not decided — due: none',
      '- Send lidar files to the designer before the regatta — owner: Wouter — due: none',
    ].join('\n')
    expect(parseActionBullets(md)).toEqual([
      { body: 'Re-cut the J2 leech, 15 mm off the top batten', owner: 'North Sails', due_on: '2027-01-15' },
      { body: 'Measure forestay length at the dock', owner: null, due_on: null },
      { body: 'Send lidar files to the designer before the regatta', owner: 'Wouter', due_on: null },
    ])
  })

  it('treats "Nothing recorded." as no actions', () => {
    expect(parseActionBullets('Nothing recorded.')).toEqual([])
    expect(parseActionBullets('- Nothing recorded.')).toEqual([])
    expect(parseActionBullets('')).toEqual([])
  })

  it('keeps a bullet with no owner/due tail as a bare action', () => {
    expect(parseActionBullets('- Check the A2 tack line chafe')).toEqual([
      { body: 'Check the A2 tack line chafe', owner: null, due_on: null },
    ])
  })

  it('does not split on a hyphen inside the task text', () => {
    expect(parseActionBullets('- Fit the J2-1 with new battens — owner: Sam — due: none')[0])
      .toEqual({ body: 'Fit the J2-1 with new battens', owner: 'Sam', due_on: null })
  })

  it('drops a due date that is not a calendar date', () => {
    expect(parseActionBullets('- Book crane — owner: Kim — due: next week')[0].due_on).toBeNull()
  })
})

describe('cleanMeetingPatch', () => {
  it('requires a date and a title to create', () => {
    expect('error' in cleanMeetingPatch({ title: 'x' }, { creating: true })).toBe(true)
    expect('error' in cleanMeetingPatch({ held_on: '2026-12-04' }, { creating: true })).toBe(true)
    const ok = cleanMeetingPatch({ held_on: '2026-12-04', title: ' Sails review ' }, { creating: true })
    expect(ok).toEqual({ patch: { held_on: '2026-12-04', title: 'Sails review' } })
  })

  it('drops unknown keys and unknown topics, dedupes attendees', () => {
    const r = cleanMeetingPatch({
      team_id: 'nope', topics: ['sails', 'gossip', 'rig'], attendees: ['Sam', ' Sam ', '', 'Kim'],
    }, { creating: false })
    expect(r).toEqual({ patch: { topics: ['sails', 'rig'], attendees: ['Sam', 'Kim'] } })
  })

  it('validates start time and ids', () => {
    expect('error' in cleanMeetingPatch({ start_min: 1500 }, { creating: false })).toBe(true)
    const r = cleanMeetingPatch({ start_min: '', sail_ids: ['not-a-uuid', '3f2b9a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b'] }, { creating: false })
    expect(r).toEqual({ patch: { start_min: null, sail_ids: ['3f2b9a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b'] } })
  })

  it('turns an empty regatta into "between regattas"', () => {
    expect(cleanMeetingPatch({ event: '  ' }, { creating: false })).toEqual({ patch: { event: null } })
  })
})

describe('gating and prompt', () => {
  it('mirrors the 0111 RLS set', () => {
    for (const r of ['admin', 'team_manager', 'coach', 'tl3']) expect(canUseMeetings(r)).toBe(true)
    for (const r of ['tl1', 'owner', 'consultant', 'guest', null]) expect(canUseMeetings(r)).toBe(false)
  })

  it('has a meeting mode whose keys match what the recorder saves', () => {
    expect(MODES.meeting.keys).toEqual(['discussion', 'decisions', 'actions', 'open_questions'])
    expect(MODES.meeting.prompt).toContain('owner:')
  })
})

describe('cleanTags', () => {
  it('trims, strips #, de-duplicates ignoring case and keeps the first spelling', () => {
    expect(cleanTags([' #J2 recut ', 'j2 RECUT', 'North  Sails', '', null, '##pre-Worlds']))
      .toEqual(['J2 recut', 'North Sails', 'pre-Worlds'])
  })
  it('caps length and count to the 0112 constraint', () => {
    expect(cleanTags(['x'.repeat(60)])[0]).toHaveLength(40)
    expect(cleanTags(Array.from({ length: 50 }, (_, i) => `t${i}`))).toHaveLength(30)
  })
  it('is accepted by cleanMeetingPatch', () => {
    expect(cleanMeetingPatch({ tags: ['#rig', 'Rig'] }, { creating: false })).toEqual({ patch: { tags: ['rig'] } })
  })
})
