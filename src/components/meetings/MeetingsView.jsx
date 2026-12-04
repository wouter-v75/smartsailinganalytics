// Campaign → Meetings. The team's technical meetings — sails, rig, boat, systems,
// performance — held at a regatta or between regattas (migration 0111).
//
// Three screens in one component, chosen by state rather than routing so the
// Campaign tab keeps its single-URL shape:
//   list     search + filters, newest first
//   actions  every open action across every meeting
//   meeting  one meeting: details, the write-up, actions, attachments, recorder
//
// Visible to coach / TL3 / team_manager / admin only — the parent does not
// render this for anyone else, and RLS returns nothing to them regardless.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RichText, FormatHint } from '../RichText'
import { AutoTextarea } from '../ui/auto-textarea'
import { uploadBlobToStorage } from '../../lib/bunny-storage-upload'
import { generateThumbnail } from '../../lib/photoStore'
import { MEETING_TOPICS } from '../../lib/meetings'
import MeetingRecorder from './MeetingRecorder'

const TOPIC_LABEL = Object.fromEntries(MEETING_TOPICS)
const TOPIC_COLOUR = { sails: '#06B6D4', rig: '#F59E0B', boat: '#A78BFA', systems: '#10B981', performance: '#F472B6', other: '#94A3B8' }
// Meeting notes first: the notes as written (typed or pasted), kept verbatim.
// The three below are the write-up — from a recording or from those notes.
const SECTIONS = [['notes', 'Meeting notes'], ['decisions', 'Decisions'], ['discussion', 'Discussion'], ['open_questions', 'Open questions']]
const FULL_WIDTH = new Set(['notes', 'discussion'])

const card = { background: '#0A1929', border: '1px solid #1E3A5A', borderRadius: 12, padding: 14 }
const btn = { background: '#0F2030', border: '1px solid #1E3A5A', color: '#CBD5E1', borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer' }
const primary = { ...btn, background: '#06B6D4', borderColor: '#06B6D4', color: '#000', fontWeight: 700 }
const input = { background: '#0A1929', border: '1px solid #1E3A5A', color: '#E2E8F0', borderRadius: 8, padding: '6px 8px', fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }
const label = { fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 4, display: 'block' }

const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// Local-date parse: Date('YYYY-MM-DD') is UTC midnight and shows the day before west of Greenwich.
const fmtDate = (iso) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
const minToHHMM = (m) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
const hhmmToMin = (s) => {
  if (!s) return null
  const [h, m] = s.split(':').map(Number)
  return Number.isNaN(h) ? null : h * 60 + (m || 0)
}
const safeName = (n) => n.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80)
const isNothing = (t) => !t || /^\s*nothing recorded\.?\s*$/i.test(t)
// Saving a recording ADDS to a section rather than replacing it: a meeting can
// be recorded in two halves, and typed notes must survive a recording.
const appendText = (prev, next) => {
  if (isNothing(next)) return prev || ''
  if (isNothing(prev)) return next
  return `${prev.trimEnd()}\n\n${next.trim()}`
}

function TopicChip({ t, on, onClick }) {
  const c = TOPIC_COLOUR[t] || '#94A3B8'
  return (
    <button type="button" onClick={onClick}
      style={{ border: `1px solid ${c}`, background: on ? c : 'transparent', color: on ? '#000' : c, borderRadius: 999, padding: '2px 10px', fontSize: 11, fontWeight: 700, cursor: onClick ? 'pointer' : 'default' }}>
      {TOPIC_LABEL[t] || t}
    </button>
  )
}

// A row of removable chips and an "Add …" button that turns into a text box.
// Enter or comma adds (several at once if pasted comma-separated), Escape or
// blur closes. Saves through onChange straight away — no Edit mode needed.
function ChipAdder({ items, onChange, addLabel, placeholder, suggestions = [], listId, colour = '#94A3B8', prefix = '', emptyText }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const lower = new Set(items.map((x) => x.toLowerCase()))
  const commit = (raw) => {
    const add = raw.split(',').map((x) => x.trim().replace(/^#+/, '')).filter((x) => x && !lower.has(x.toLowerCase()))
    if (add.length) onChange([...items, ...add])
    setText('')
  }
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {!items.length && !open && emptyText && <span style={{ fontSize: 12, color: '#64748B' }}>{emptyText}</span>}
      {items.map((x) => (
        <span key={x} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: colour, border: `1px solid ${colour}66`, borderRadius: 999, padding: '2px 4px 2px 10px' }}>
          {prefix}{x}
          <button type="button" title="Remove" onClick={() => onChange(items.filter((y) => y !== x))}
            style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', fontSize: 12, padding: '0 4px' }}>✕</button>
        </span>
      ))}
      {open ? (
        <>
          <input autoFocus list={listId} value={text} placeholder={placeholder}
            onChange={(e) => { const v = e.target.value; if (v.endsWith(',')) commit(v); else setText(v) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commit(text) }
              if (e.key === 'Escape') { setText(''); setOpen(false) }
            }}
            onBlur={() => { if (text.trim()) commit(text); setOpen(false) }}
            style={{ ...input, padding: '3px 8px', fontSize: 12, width: 200 }} />
          <datalist id={listId}>
            {suggestions.filter((x) => !lower.has(x.toLowerCase())).map((x) => <option key={x} value={x} />)}
          </datalist>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)}
          style={{ ...btn, padding: '3px 10px', fontSize: 12, borderStyle: 'dashed', color: colour }}>
          + {addLabel}
        </button>
      )}
    </div>
  )
}

// ── Shared reference data: sails, rig tunes, regattas, crew names ───────────
function useRefData(teamId, boatId) {
  const [sails, setSails] = useState([])
  const [tunes, setTunes] = useState([])
  const [sessions, setSessions] = useState([])
  const [used, setUsed] = useState({ tags: [], crew: [] })
  // Tags and attendee names already in use — re-read after a meeting changes so
  // a tag added on one meeting is suggested on the next.
  const reloadUsed = useCallback(() => {
    fetch(`/api/teams/${teamId}/boats/${boatId}/meetings/tags`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) setUsed({ tags: j.tags || [], crew: j.crew || [] }) }).catch(() => {})
  }, [teamId, boatId])
  useEffect(() => { reloadUsed() }, [reloadUsed])
  useEffect(() => {
    let off = false
    fetch(`/api/teams/${teamId}/sails?boat_id=${boatId}`).then((r) => (r.ok ? r.json() : { sails: [] }))
      .then((j) => { if (!off) setSails(j.sails || []) }).catch(() => {})
    fetch(`/api/teams/${teamId}/rig-tunes?boat_id=${boatId}`).then((r) => (r.ok ? r.json() : { rigTunes: [] }))
      .then((j) => { if (!off) setTunes(j.rigTunes || []) }).catch(() => {})
    fetch(`/api/teams/${teamId}/boats/${boatId}/campaign/calendar`).then((r) => (r.ok ? r.json() : { sessions: [] }))
      .then((j) => { if (!off) setSessions(j.sessions || []) }).catch(() => {})
    return () => { off = true }
  }, [teamId, boatId])
  const events = useMemo(() => Array.from(new Set(sessions.map((s) => s.event).filter(Boolean))).sort(), [sessions])
  // The regatta a date falls in, if any — the default for a meeting held that day.
  const eventOn = useCallback((date) => (sessions.find((s) => s.date === date && s.event) || {}).event || null, [sessions])
  // Attendee and action-owner suggestions: the crew list ONLY — the team's own
  // SSA members (0113). NOT the debrief glossary: that is the recogniser's word
  // list and carries rival crew and suppliers so their names are spelt right.
  return { sails, tunes, events, eventOn, people: used.crew, tagsInUse: used.tags, reloadUsed }
}

export default function MeetingsView({ teamId, boatId, isMobile, initialMeetingId, initialNewDate, onConsumeInitial }) {
  const base = `/api/teams/${teamId}/boats/${boatId}/meetings`
  const ref = useRefData(teamId, boatId)
  const [screen, setScreen] = useState('list') // list | actions | meeting
  const [openId, setOpenId] = useState(null)

  // One-shot jumps from the Day page: open a meeting, or start one on that day.
  useEffect(() => {
    if (initialMeetingId) { setOpenId(initialMeetingId); setScreen('meeting') }
    else if (initialNewDate) { createMeeting(initialNewDate) }
    if ((initialMeetingId || initialNewDate) && onConsumeInitial) onConsumeInitial()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMeetingId, initialNewDate])

  const [createErr, setCreateErr] = useState(null)
  async function createMeeting(date) {
    setCreateErr(null)
    const d = date || todayStr()
    const ev = ref.eventOn(d)
    const res = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ held_on: d, title: 'New technical meeting', event: ev }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setCreateErr(j.error || 'could not create the meeting'); return }
    setOpenId(j.meeting.id); setScreen('meeting')
  }

  const tabBtn = (id, text) => (
    <button key={id} onClick={() => setScreen(id)}
      style={{ ...btn, background: screen === id ? '#0F2A45' : 'transparent', color: screen === id ? '#E2E8F0' : '#94A3B8', fontWeight: 700 }}>
      {text}
    </button>
  )

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        {tabBtn('list', 'All meetings')}
        {tabBtn('actions', 'Open actions')}
        <div style={{ flex: 1 }} />
        <button style={primary} onClick={() => createMeeting()}>+ New meeting</button>
      </div>
      {createErr && <div style={{ color: '#F87171', fontSize: 12, marginBottom: 10 }}>{createErr}</div>}

      {screen === 'list' && (
        <MeetingList base={base} refData={ref} isMobile={isMobile} onOpen={(id) => { setOpenId(id); setScreen('meeting') }} />
      )}
      {screen === 'actions' && (
        <OpenActions base={base} isMobile={isMobile} onOpen={(id) => { setOpenId(id); setScreen('meeting') }} />
      )}
      {screen === 'meeting' && openId && (
        <MeetingDetail key={openId} base={base} id={openId} teamId={teamId} boatId={boatId} refData={ref} isMobile={isMobile}
          onBack={() => { setScreen('list'); setOpenId(null) }} />
      )}
    </div>
  )
}

// ── List ────────────────────────────────────────────────────────────────────
function MeetingList({ base, refData, isMobile, onOpen }) {
  const [q, setQ] = useState('')
  const [topic, setTopic] = useState(null)
  const [event, setEvent] = useState('')
  const [sail, setSail] = useState('')
  const [tag, setTag] = useState('')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (topic) p.set('topic', topic)
    if (event) p.set('event', event)
    if (sail) p.set('sail', sail)
    if (tag) p.set('tag', tag)
    let off = false
    // Debounced: the search box fires on every keystroke.
    const t = setTimeout(() => {
      fetch(`${base}?${p}`).then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (off) return
        if (!r.ok) { setErr(j.error || `HTTP ${r.status}`); setRows([]); return }
        setErr(null); setRows(j.meetings || [])
      }).catch((e) => { if (!off) { setErr(e.message); setRows([]) } })
    }, q ? 300 : 0)
    return () => { off = true; clearTimeout(t) }
  }, [base, q, topic, event, sail, tag])

  const sailName = (id) => (refData.sails.find((s) => s.id === id) || {}).name

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, decisions, transcripts…"
          style={{ ...input, flex: '1 1 240px' }} />
        <select value={event} onChange={(e) => setEvent(e.target.value)} style={input}>
          <option value="">All regattas</option>
          <option value="-">Between regattas</option>
          {refData.events.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
        </select>
        {refData.sails.length > 0 && (
          <select value={sail} onChange={(e) => setSail(e.target.value)} style={input}>
            <option value="">Any sail</option>
            {refData.sails.filter((s) => !s.retired).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {refData.tagsInUse.length > 0 && (
          <select value={tag} onChange={(e) => setTag(e.target.value)} style={input}>
            <option value="">Any tag</option>
            {refData.tagsInUse.map((t) => <option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}
          </select>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {MEETING_TOPICS.map(([k]) => <TopicChip key={k} t={k} on={topic === k} onClick={() => setTopic(topic === k ? null : k)} />)}
      </div>

      {err && <div style={{ color: '#F87171', fontSize: 12, marginBottom: 10 }}>{err}</div>}
      {rows === null && <div style={{ color: '#8A97A9', fontSize: 13 }}>Loading…</div>}
      {rows && rows.length === 0 && !err && (
        <div style={{ ...card, color: '#8A97A9', fontSize: 13 }}>
          {q || topic || event || sail || tag ? 'No meetings match.' : 'No meetings yet. Start one with “+ New meeting”, then record it or type the notes.'}
        </div>
      )}
      <div style={{ display: 'grid', gap: 10 }}>
        {(rows || []).map((m) => {
          const firstDecision = (m.decisions || '').split('\n').map((l) => l.replace(/^[-*•]\s*/, '').replace(/\*\*/g, '').trim())
            .find((l) => l && !isNothing(l))
          return (
            <button key={m.id} onClick={() => onOpen(m.id)}
              style={{ ...card, textAlign: 'left', cursor: 'pointer', color: '#E2E8F0', display: 'block', width: '100%' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: '#94A3B8' }}>{fmtDate(m.held_on)}{m.start_min != null ? ` · ${minToHHMM(m.start_min)}` : ''}</span>
                <span style={{ fontSize: 11, color: m.event ? '#FCD34D' : '#64748B' }}>{m.event || 'Between regattas'}</span>
                <div style={{ flex: 1 }} />
                {m.open_actions > 0 && <span style={{ fontSize: 11, color: '#F59E0B', fontWeight: 700 }}>{m.open_actions} open action{m.open_actions === 1 ? '' : 's'}</span>}
                {m.has_transcript && <span title="Has a transcript" style={{ fontSize: 11, color: '#64748B' }}>🎙</span>}
              </div>
              <div style={{ fontSize: 15, fontWeight: 800, margin: '4px 0 6px' }}>{m.title}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {(m.topics || []).map((t) => <TopicChip key={t} t={t} on />)}
                {(m.tags || []).map((t) => <span key={t} style={{ fontSize: 11, color: '#A3B8CC' }}>#{t}</span>)}
                {(m.sail_ids || []).map((id) => sailName(id) && (
                  <span key={id} style={{ fontSize: 11, color: '#06B6D4', border: '1px solid #164E63', borderRadius: 6, padding: '1px 6px' }}>{sailName(id)}</span>
                ))}
                {m.attendees && m.attendees.length > 0 && (
                  <span style={{ fontSize: 11, color: '#8A97A9' }}>{m.attendees.slice(0, isMobile ? 3 : 6).join(', ')}{m.attendees.length > (isMobile ? 3 : 6) ? '…' : ''}</span>
                )}
              </div>
              {firstDecision && <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 8 }}>✔ {firstDecision}</div>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── Open actions across every meeting ───────────────────────────────────────
function OpenActions({ base, isMobile, onOpen }) {
  const [status, setStatus] = useState('open')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const load = useCallback(() => {
    fetch(`${base}/actions?status=${status}`).then(async (r) => {
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(j.error || `HTTP ${r.status}`); setRows([]); return }
      setErr(null); setRows(j.actions || [])
    }).catch((e) => { setErr(e.message); setRows([]) })
  }, [base, status])
  useEffect(() => { load() }, [load])

  async function toggle(a) {
    const next = a.status === 'open' ? 'done' : 'open'
    setRows((rs) => rs.map((r) => (r.id === a.id ? { ...r, status: next } : r)))
    const res = await fetch(`${base}/${a.meeting.id}/actions`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, status: next }),
    })
    if (!res.ok) { setErr('could not update that action'); load() }
  }

  const today = todayStr()
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {[['open', 'Open'], ['done', 'Done'], ['all', 'All']].map(([k, t]) => (
          <button key={k} onClick={() => setStatus(k)} style={{ ...btn, background: status === k ? '#0F2A45' : 'transparent', color: status === k ? '#E2E8F0' : '#94A3B8' }}>{t}</button>
        ))}
      </div>
      {err && <div style={{ color: '#F87171', fontSize: 12, marginBottom: 10 }}>{err}</div>}
      {rows === null && <div style={{ color: '#8A97A9', fontSize: 13 }}>Loading…</div>}
      {rows && rows.length === 0 && <div style={{ ...card, color: '#8A97A9', fontSize: 13 }}>{status === 'open' ? 'Nothing open. 👍' : 'None.'}</div>}
      <div style={{ ...card, padding: rows && rows.length ? 6 : 0, display: rows && rows.length ? 'block' : 'none' }}>
        {(rows || []).map((a) => {
          const overdue = a.status === 'open' && a.due_on && a.due_on < today
          return (
            <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 8px', borderBottom: '1px solid #12283F', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
              <input type="checkbox" checked={a.status === 'done'} onChange={() => toggle(a)} style={{ marginTop: 3 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: a.status === 'done' ? '#64748B' : '#E2E8F0', textDecoration: a.status === 'done' ? 'line-through' : 'none' }}>{a.body}</div>
                <button onClick={() => onOpen(a.meeting.id)} style={{ background: 'none', border: 'none', padding: 0, color: '#06B6D4', fontSize: 11, cursor: 'pointer' }}>
                  {a.meeting.title} · {fmtDate(a.meeting.held_on)}
                </button>
              </div>
              <div style={{ fontSize: 12, color: '#94A3B8', minWidth: 90 }}>{a.owner || <i style={{ color: '#64748B' }}>no owner</i>}</div>
              <div style={{ fontSize: 12, minWidth: 90, color: overdue ? '#F87171' : '#94A3B8', fontWeight: overdue ? 700 : 400 }}>
                {a.due_on ? `${overdue ? 'overdue · ' : ''}${fmtDate(a.due_on)}` : ''}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── One meeting ─────────────────────────────────────────────────────────────
function MeetingDetail({ base, id, teamId, boatId, refData, isMobile, onBack }) {
  const url = `${base}/${id}`
  const [m, setM] = useState(null)
  const [actions, setActions] = useState([])
  const [err, setErr] = useState(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [showTx, setShowTx] = useState(false)
  const [uploading, setUploading] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(url)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setErr(j.error || `HTTP ${res.status}`); return null }
    setErr(null); setM(j.meeting); setActions(j.actions || [])
    return j.meeting
  }, [url])

  // A brand-new meeting opens straight into edit mode with the title selected:
  // the placeholder title is there to satisfy NOT NULL, not to be kept.
  useEffect(() => {
    load().then((mm) => {
      if (mm && mm.title === 'New technical meeting' && !mm.notes && !mm.discussion && !mm.decisions) {
        setDraft(toDraft(mm)); setEditing(true)
      }
    })
  }, [load])

  const toDraft = (mm) => ({
    title: mm.title, held_on: mm.held_on, start: minToHHMM(mm.start_min), topics: mm.topics || [],
    event: mm.event || '', location: mm.location || '',
    sail_ids: mm.sail_ids || [], rig_tune_ids: mm.rig_tune_ids || [],
    notes: mm.notes || '', discussion: mm.discussion || '', decisions: mm.decisions || '', open_questions: mm.open_questions || '',
  })

  async function patch(body) {
    const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`)
    setM(j.meeting)
    return j.meeting
  }

  async function saveDraft() {
    setSaving(true); setErr(null)
    try {
      await patch({
        title: draft.title, held_on: draft.held_on, start_min: hhmmToMin(draft.start), topics: draft.topics,
        event: draft.event || null, location: draft.location || null,
        sail_ids: draft.sail_ids, rig_tune_ids: draft.rig_tune_ids,
        notes: draft.notes, discussion: draft.discussion, decisions: draft.decisions, open_questions: draft.open_questions,
      })
      setEditing(false)
    } catch (e) { setErr(e.message) } finally { setSaving(false) }
  }

  // The recorder's result is ADDED to what the meeting already holds.
  // From a recording (transcript set) or pasted notes (notes set, with or
  // without the AI write-up in fields). Everything is ADDED to what is there.
  async function onRecorded({ fields, actions: proposed, transcript, meta, notes }) {
    const cur = (await load()) || m
    const body = {
      discussion: appendText(cur.discussion, fields.discussion),
      decisions: appendText(cur.decisions, fields.decisions),
      open_questions: appendText(cur.open_questions, fields.open_questions),
    }
    if (notes) body.notes = appendText(cur.notes, notes)
    if (transcript) {
      body.transcript = cur.transcript ? `${cur.transcript.trimEnd()}\n\n— — —\n\n${transcript}` : transcript
      body.transcript_meta = meta
    }
    await patch(body)
    if (proposed.length) {
      const res = await fetch(`${url}/actions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actions: proposed }),
      })
      if (!res.ok) throw new Error('the notes were saved, but the actions were not — add them by hand')
    }
    const fresh = await load()
    // A recording made while the header is open in Edit must not be wiped by
    // the next Save, which sends the sections from the draft.
    if (fresh) setDraft((d) => (d ? { ...d, notes: fresh.notes || '', discussion: fresh.discussion || '', decisions: fresh.decisions || '', open_questions: fresh.open_questions || '' } : d))
  }

  // Attendees and tags save on every change, outside Edit mode.
  async function saveList(key, list) {
    setM((x) => ({ ...x, [key]: list }))
    try { await patch({ [key]: list }); refData.reloadUsed() }
    catch (e) { setErr(e.message); load() }
  }

  async function addAction() {
    const res = await fetch(`${url}/actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: 'New action' }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setErr(j.error || 'could not add'); return }
    setActions((as) => [...as, ...(j.actions || [])])
  }
  async function updateAction(a, p) {
    setActions((as) => as.map((x) => (x.id === a.id ? { ...x, ...p } : x)))
    const res = await fetch(`${url}/actions`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, ...p }),
    })
    if (!res.ok) { setErr('could not save that action'); load() }
  }
  async function removeAction(a) {
    if (!confirm('Delete this action?')) return
    setActions((as) => as.filter((x) => x.id !== a.id))
    await fetch(`${url}/actions?id=${a.id}`, { method: 'DELETE' })
  }

  async function uploadFiles(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    setUploading(true); setErr(null)
    const failed = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      try {
        const key = `meetings/${id}/${Date.now()}-${i}-${safeName(f.name)}`
        await uploadBlobToStorage({ key, blob: f, contentType: f.type })
        let thumb_key = null
        if (/^image\//.test(f.type || '')) {
          try {
            const tb = await generateThumbnail(f, 480, 0.78)
            thumb_key = `${key}.thumb.jpg`
            await uploadBlobToStorage({ key: thumb_key, blob: tb, contentType: 'image/jpeg' })
          } catch { thumb_key = null }
        }
        const res = await fetch(`${url}/documents`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: f.name, key, thumb_key, bytes: f.size, content_type: f.type }),
        })
        if (!res.ok) failed.push(f.name)
      } catch { failed.push(f.name) }
    }
    if (failed.length) setErr(`Could not attach: ${failed.join(', ')}`)
    setUploading(false)
    load()
  }
  async function removeDoc(key) {
    if (!confirm('Remove this attachment?')) return
    await fetch(`${url}/documents`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) })
    load()
  }

  async function deleteMeeting() {
    if (!confirm(`Delete “${m.title}” and its actions? This cannot be undone.`)) return
    const res = await fetch(url, { method: 'DELETE' })
    if (res.ok) onBack(); else setErr('could not delete')
  }

  async function copyTranscript() {
    try { await navigator.clipboard.writeText(m.transcript || '') } catch { setShowTx(true) }
  }

  if (err && !m) return <div style={{ color: '#F87171', fontSize: 13 }}>{err} <button style={btn} onClick={onBack}>Back</button></div>
  if (!m) return <div style={{ color: '#8A97A9', fontSize: 13 }}>Loading…</div>

  const sailName = (sid) => (refData.sails.find((s) => s.id === sid) || {}).name
  const tuneName = (tid) => { const t = refData.tunes.find((x) => x.id === tid); return t ? `${t.name}${t.revision ? ` (${t.revision})` : ''}` : null }
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }))
  const toggleIn = (k, v) => setDraft((d) => ({ ...d, [k]: d[k].includes(v) ? d[k].filter((x) => x !== v) : [...d[k], v] }))
  const today = todayStr()
  const docs = m.documents || []
  const pics = docs.filter((d) => /^image\//.test(d.content_type || ''))
  const files = docs.filter((d) => !/^image\//.test(d.content_type || ''))

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button style={btn} onClick={onBack}>← Meetings</button>
        <div style={{ flex: 1 }} />
        {!editing && <button style={btn} onClick={() => { setDraft(toDraft(m)); setEditing(true) }}>Edit</button>}
        {!editing && <button style={{ ...btn, color: '#F87171' }} onClick={deleteMeeting}>Delete</button>}
      </div>
      {err && <div style={{ color: '#F87171', fontSize: 12 }}>{err}</div>}

      {/* ── Recording: the first thing on the page ── */}
      <MeetingRecorder teamId={teamId} boatId={boatId} isMobile={isMobile} onSave={onRecorded} />

      {/* ── Header ── */}
      <div style={card}>
        {editing ? (
          <div style={{ display: 'grid', gap: 10 }}>
            <div>
              <span style={label}>Title</span>
              <input autoFocus value={draft.title} onChange={(e) => set('title', e.target.value)}
                onFocus={(e) => { if (draft.title === 'New technical meeting') e.target.select() }}
                style={{ ...input, width: '100%', fontSize: 15, fontWeight: 700 }} />
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <span style={label}>Date</span>
                <input type="date" value={draft.held_on} style={input}
                  onChange={(e) => {
                    const d = e.target.value
                    // Follow the calendar unless the user has already chosen a regatta.
                    setDraft((x) => ({ ...x, held_on: d, event: x.event || refData.eventOn(d) || '' }))
                  }} />
              </div>
              <div>
                <span style={label}>Start (local)</span>
                <input type="time" value={draft.start} onChange={(e) => set('start', e.target.value)} style={input} />
              </div>
              <div style={{ flex: '1 1 180px' }}>
                <span style={label}>Regatta</span>
                <input list="meeting-events" value={draft.event} onChange={(e) => set('event', e.target.value)}
                  placeholder="Between regattas" style={{ ...input, width: '100%' }} />
                <datalist id="meeting-events">{refData.events.map((ev) => <option key={ev} value={ev} />)}</datalist>
              </div>
              <div style={{ flex: '1 1 160px' }}>
                <span style={label}>Location</span>
                <input value={draft.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. sail loft, Zoom" style={{ ...input, width: '100%' }} />
              </div>
            </div>
            <div>
              <span style={label}>Topics</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {MEETING_TOPICS.map(([k]) => <TopicChip key={k} t={k} on={draft.topics.includes(k)} onClick={() => toggleIn('topics', k)} />)}
              </div>
            </div>
            {refData.sails.length > 0 && (
              <div>
                <span style={label}>Sails discussed</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {refData.sails.filter((s) => !s.retired || draft.sail_ids.includes(s.id)).map((s) => {
                    const on = draft.sail_ids.includes(s.id)
                    return (
                      <button key={s.id} type="button" onClick={() => toggleIn('sail_ids', s.id)}
                        style={{ fontSize: 11, borderRadius: 6, padding: '2px 8px', cursor: 'pointer', border: '1px solid #164E63', background: on ? '#06B6D4' : 'transparent', color: on ? '#000' : '#06B6D4' }}>
                        {s.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            {refData.tunes.length > 0 && (
              <div>
                <span style={label}>Rig tune discussed</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {refData.tunes.map((t) => {
                    const on = draft.rig_tune_ids.includes(t.id)
                    return (
                      <button key={t.id} type="button" onClick={() => toggleIn('rig_tune_ids', t.id)}
                        style={{ fontSize: 11, borderRadius: 6, padding: '2px 8px', cursor: 'pointer', border: '1px solid #78350F', background: on ? '#F59E0B' : 'transparent', color: on ? '#000' : '#F59E0B' }}>
                        {t.name}{t.revision ? ` (${t.revision})` : ''}{t.is_active ? ' · active' : ''}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              {fmtDate(m.held_on)}{m.start_min != null ? ` · ${minToHHMM(m.start_min)}` : ''}
              {' · '}<span style={{ color: m.event ? '#FCD34D' : '#64748B' }}>{m.event || 'Between regattas'}</span>
              {m.location ? ` · ${m.location}` : ''}
            </div>
            <div style={{ fontSize: 19, fontWeight: 800, margin: '4px 0 8px' }}>{m.title}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(m.topics || []).map((t) => <TopicChip key={t} t={t} on />)}
              {(m.sail_ids || []).map((sid) => (
                <span key={sid} style={{ fontSize: 11, color: '#06B6D4', border: '1px solid #164E63', borderRadius: 6, padding: '1px 6px' }}>
                  {sailName(sid) || 'sail no longer in the inventory'}
                </span>
              ))}
              {(m.rig_tune_ids || []).map((tid) => (
                <span key={tid} style={{ fontSize: 11, color: '#F59E0B', border: '1px solid #78350F', borderRadius: 6, padding: '1px 6px' }}>
                  {tuneName(tid) || 'rig tune no longer listed'}
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ── Attendees & tags — live, in or out of Edit ── */}
      <div style={{ ...card, display: 'grid', gap: 12 }}>
        <div>
          <span style={label}>Attendees</span>
          <ChipAdder items={m.attendees || []} onChange={(l) => saveList('attendees', l)}
            addLabel="Add meeting attendees" placeholder="Name — Enter to add" listId="meeting-people"
            suggestions={refData.people} colour="#CBD5E1" emptyText="No attendees yet." />
        </div>
        <div>
          <span style={label}>Tags</span>
          <ChipAdder items={m.tags || []} onChange={(l) => saveList('tags', l)}
            addLabel="Add tags" placeholder="e.g. J2 recut — Enter to add" listId="meeting-tags"
            suggestions={refData.tagsInUse.map((t) => t.tag)} colour="#A3B8CC" prefix="#" emptyText="No tags yet." />
        </div>
      </div>

      {/* ── Write-up ── */}
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr' }}>
        {SECTIONS.map(([k, title]) => (
          <div key={k} style={{ ...card, gridColumn: !isMobile && FULL_WIDTH.has(k) ? '1 / -1' : 'auto' }}>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>{title}</div>
            {editing ? (
              <>
                <AutoTextarea value={draft[k]} onChange={(e) => set(k, e.target.value)}
                  style={{ ...input, width: '100%', minHeight: 80, resize: 'vertical' }} />
                <FormatHint />
              </>
            ) : isNothing(m[k]) ? (
              <div style={{ fontSize: 12, color: '#64748B' }}>Nothing recorded.</div>
            ) : (
              <RichText text={m[k]} />
            )}
          </div>
        ))}
      </div>

      {editing && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={primary} disabled={saving} onClick={saveDraft}>{saving ? 'Saving…' : 'Save'}</button>
          <button style={btn} disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      )}

      {/* ── Actions ── */}
      <div style={card}>
        <datalist id="meeting-people-owners">{refData.people.map((c) => <option key={c} value={c} />)}</datalist>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>Actions</div>
          <button style={btn} onClick={addAction}>+ Add</button>
        </div>
        {!actions.length && <div style={{ fontSize: 12, color: '#64748B' }}>No actions.</div>}
        {actions.map((a) => {
          const overdue = a.status === 'open' && a.due_on && a.due_on < today
          return (
            <div key={a.id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #12283F', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
              <input type="checkbox" checked={a.status === 'done'} onChange={() => updateAction(a, { status: a.status === 'done' ? 'open' : 'done' })} />
              <input defaultValue={a.body} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== a.body) updateAction(a, { body: v }) }}
                style={{ ...input, flex: 1, minWidth: 160, padding: '4px 6px', fontSize: 12, textDecoration: a.status === 'done' ? 'line-through' : 'none', color: a.status === 'done' ? '#64748B' : '#E2E8F0' }} />
              <input list="meeting-people-owners" defaultValue={a.owner || ''} placeholder="owner"
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== (a.owner || '')) updateAction(a, { owner: v || null }) }}
                style={{ ...input, width: 120, padding: '4px 6px', fontSize: 12 }} />
              <input type="date" value={a.due_on || ''} onChange={(e) => updateAction(a, { due_on: e.target.value || null })}
                style={{ ...input, width: 136, padding: '4px 6px', fontSize: 12, borderColor: overdue ? '#F87171' : '#1E3A5A' }} />
              <button title="Delete" onClick={() => removeAction(a)} style={{ ...btn, padding: '2px 8px', color: '#8A97A9' }}>✕</button>
            </div>
          )
        })}
      </div>

      {/* ── Attachments ── */}
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>Attachments</div>
          <label style={{ ...btn, display: 'inline-block' }}>
            {uploading ? 'Uploading…' : '+ Attach'}
            <input type="file" multiple disabled={uploading} onChange={uploadFiles} style={{ display: 'none' }} />
          </label>
        </div>
        {!docs.length && <div style={{ fontSize: 12, color: '#64748B' }}>Sail photos, design PDFs, whiteboard shots…</div>}
        {pics.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: files.length ? 10 : 0 }}>
            {pics.map((d) => (
              <div key={d.key} style={{ position: 'relative' }}>
                <a href={d.url} target="_blank" rel="noreferrer">
                  <img src={d.thumb_url || d.url} alt={d.name} style={{ width: 94, height: 94, objectFit: 'cover', borderRadius: 8, border: '1px solid #1E3A5A' }} />
                </a>
                <button onClick={() => removeDoc(d.key)} title="Remove"
                  style={{ position: 'absolute', top: 2, right: 2, background: '#000a', border: 'none', color: '#fff', borderRadius: 4, fontSize: 10, cursor: 'pointer' }}>✕</button>
              </div>
            ))}
          </div>
        )}
        {files.map((d) => (
          <div key={d.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, padding: '3px 0' }}>
            <a href={d.url} target="_blank" rel="noreferrer" style={{ color: '#06B6D4', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</a>
            <button onClick={() => removeDoc(d.key)} style={{ ...btn, padding: '1px 8px', fontSize: 11 }}>Remove</button>
          </div>
        ))}
      </div>

      {/* ── Transcript ── */}
      {m.transcript && (
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>Transcript</div>
            <span style={{ fontSize: 11, color: '#64748B' }}>{m.transcript.length.toLocaleString()} characters · audio not kept</span>
            <button style={btn} onClick={copyTranscript}>Copy</button>
            <button style={btn} onClick={() => setShowTx((v) => !v)}>{showTx ? 'Hide' : 'Show'}</button>
          </div>
          {showTx && (
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: '#CBD5E1', marginTop: 10, maxHeight: 480, overflow: 'auto' }}>{m.transcript}</pre>
          )}
        </div>
      )}
    </div>
  )
}

// ── Day page strip ──────────────────────────────────────────────────────────
// "Meetings this day" on Campaign → Day, for the tier that can see meetings.
// Lists what was held that day and offers to log one; the meeting itself opens
// in the Meetings sub-tab.
export function DayMeetingsCard({ teamId, boatId, date, onOpenMeeting, onNewMeeting, wrapperStyle }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let off = false
    fetch(`/api/teams/${teamId}/boats/${boatId}/meetings?date=${date}`)
      .then((r) => (r.ok ? r.json() : { meetings: [] }))
      .then((j) => { if (!off) setRows(j.meetings || []) })
      .catch(() => { if (!off) setRows([]) })
    return () => { off = true }
  }, [teamId, boatId, date])

  return (
    <div style={{ ...card, ...(wrapperStyle || {}) }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: rows && rows.length ? 8 : 0 }}>
        <div style={{ fontSize: 13, fontWeight: 800, flex: 1 }}>Technical meetings</div>
        <button style={btn} onClick={() => onNewMeeting(date)}>+ Log a meeting</button>
      </div>
      {rows && rows.map((m) => (
        <button key={m.id} onClick={() => onOpenMeeting(m.id)}
          style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderTop: '1px solid #12283F', padding: '6px 0', cursor: 'pointer', color: '#E2E8F0' }}>
          <span style={{ fontSize: 12, color: '#94A3B8', minWidth: 40 }}>{minToHHMM(m.start_min)}</span>
          <span style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>{m.title}</span>
          {(m.topics || []).slice(0, 3).map((t) => <TopicChip key={t} t={t} on />)}
          {m.open_actions > 0 && <span style={{ fontSize: 11, color: '#F59E0B' }}>{m.open_actions} open</span>}
        </button>
      ))}
    </div>
  )
}
