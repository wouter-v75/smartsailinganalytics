// Record a technical meeting — live in the browser, or from a file — and turn it
// into the meeting's four sections plus proposed actions.
//
// Two ways in, one pipeline out. A laptop on the table records live; a voice
// recorder, phone memo or Zoom/Teams export comes in as a file. Either way the
// audio goes through runAudioBrief in 'meeting' mode (compress + chunk in the
// browser → transcribe → summarise) and is then DROPPED: per Wouter, 4 Dec 2026,
// meeting audio is not kept once it is transcribed. Nothing here uploads audio
// to storage, so there is nothing to delete later.
//
// The one exception is failure. If processing dies after a live recording, the
// audio exists nowhere but this tab, so the panel offers it as a DOWNLOAD to the
// user's own machine. Losing an hour of meeting to a dropped connection is the
// outcome this has to prevent; a local file the user chose to save is not SSA
// keeping audio.
//
// CONSENT. The team gate (0078/0105) covers SSA users. Meetings also have people
// in the room who are NOT users — the sailmaker, the designer — so the recorder
// additionally asks the person pressing record to confirm the room was told.
//
// PASTED NOTES. The third button takes notes as written (someone's laptop, a
// shared doc) — no audio, so no consent step. "Save notes" files them verbatim
// in the meeting's Meeting notes section; "SSA AI Mistral summarise" also runs
// them through the same Mistral write-up as a recording and opens the same
// review panel, so Decisions / Discussion / Open questions / Actions are filled
// the same way whichever route the meeting came in by.
//
// Props: { teamId, boatId, isMobile,
//          onSave({ fields, actions, transcript, meta, notes }) => Promise }
//   fields/actions empty and transcript null when notes are saved without AI.
import React, { useEffect, useRef, useState } from 'react'
import { runAudioBrief, holdWakeLock, summariseText } from '../../lib/debriefAudio'
import { startRecording, isRecordingSupported } from '../../lib/micRecord'
import { loadBoatVocab } from '../../lib/boatVocab'
import { parseActionBullets } from '../../lib/meetings'
import { AutoTextarea } from '../ui/auto-textarea'

// Three hours: a long design review, not a pocket left recording all day.
const LIVE_MAX_MS = 3 * 60 * 60 * 1000

const STAGE = { compress: 'Preparing audio', transcribe: 'Transcribing', summarise: 'Writing up', done: 'Done' }
const FIELDS = [
  ['discussion', 'Discussion'],
  ['decisions', 'Decisions'],
  ['open_questions', 'Open questions'],
]

const hms = (ms) => {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`
}

const btn = { background: '#0F2030', border: '1px solid #1E3A5A', color: '#CBD5E1', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }
const primary = { ...btn, background: '#06253044', borderColor: '#06B6D4', color: '#06B6D4', fontWeight: 700 }
// The two buttons at the top of a meeting: big enough to find in a hurry.
const big = (c) => ({
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  background: `${c}1F`, border: `1.5px solid ${c}`, color: c, borderRadius: 10,
  padding: '14px 12px', fontSize: 15, fontWeight: 800, cursor: 'pointer', width: '100%',
})
const inp = { background: '#0A1929', border: '1px solid #1E3A5A', color: '#E2E8F0', borderRadius: 6, padding: '4px 6px', fontSize: 12, fontFamily: 'inherit' }

export default function MeetingRecorder({ teamId, boatId, isMobile, onSave }) {
  const fileRef = useRef(null)
  const recRef = useRef(null)
  const wakeRef = useRef(null)
  const [vocab, setVocab] = useState(null)
  // Read through a ref by process(): a recording stopped by the 3-hour cap runs
  // from the closure of the render that STARTED it.
  const vocabRef = useRef(null)
  vocabRef.current = vocab

  const [consent, setConsent] = useState(null)
  // Which button was pressed and is waiting on the room-consent confirmation:
  // 'live' | 'upload' | null. gateOk is the team consent check for that press —
  // null while it is running.
  const [confirmFor, setConfirmFor] = useState(null)
  const [gateOk, setGateOk] = useState(null)
  const [blocked, setBlocked] = useState(false)

  const [recording, setRecording] = useState(false)
  const [ms, setMs] = useState(0)
  const [level, setLevel] = useState(0)

  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState(null)
  const [pct, setPct] = useState(0)
  const [err, setErr] = useState(null)
  // A live recording whose processing failed. Kept in memory only, offered as a
  // download, and cleared the moment it is processed or discarded.
  const [orphan, setOrphan] = useState(null)

  const [result, setResult] = useState(null) // { fields, transcript, meta, actions:[{…, keep}], notes }
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [showTx, setShowTx] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => { loadBoatVocab(teamId, boatId).then(setVocab) }, [teamId, boatId])
  useEffect(() => {
    if (!teamId) return
    let off = false
    fetch(`/api/teams/${teamId}/recording-consent`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j) setConsent(j) }).catch(() => {})
    return () => { off = true }
  }, [teamId])
  // Leaving the page mid-meeting must not leave the mic open.
  useEffect(() => () => {
    try { recRef.current && recRef.current.cancel() } catch { /* */ }
    try { wakeRef.current && wakeRef.current() } catch { /* */ }
  }, [])
  // …and closing the tab mid-meeting should at least ask first.
  useEffect(() => {
    if (!recording && !busy && !orphan) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [recording, busy, orphan])

  // Re-checked on press, as in AudioBrief: a withdrawal has to bite at once.
  async function gate() {
    setErr(null); setBlocked(false)
    let c = consent
    try {
      const r = await fetch(`/api/teams/${teamId}/recording-consent`)
      if (r.ok) { c = await r.json(); setConsent(c) }
    } catch { /* fall back to what we had */ }
    if (c && !c.allConsented) { setBlocked(true); return false }
    return true
  }

  // Pressing either top button runs the team check straight away and asks the
  // room question. The team check finishes BEFORE the confirm button can be
  // pressed, so that click is still a direct user gesture: a file picker opened
  // after an await is blocked by Safari, which is the reason for the two steps.
  async function press(kind) {
    setConfirmFor(kind); setGateOk(null)
    const ok = await gate()
    setGateOk(ok)
    if (!ok) setConfirmFor(null)
  }

  async function startLive() {
    setConfirmFor(null)
    try {
      // micRecord's own cap stops the recorder and keeps the audio to itself,
      // so a later stop() would come back empty. Stop it OURSELVES at the limit,
      // through the normal path, and give micRecord's cap a minute's headroom.
      let capped = false
      const rec = await startRecording({
        maxMs: LIVE_MAX_MS + 60 * 1000,
        onTick: (t, lv) => {
          setMs(t); setLevel(lv)
          if (t >= LIVE_MAX_MS && !capped) { capped = true; stopLive() }
        },
      })
      recRef.current = rec
      wakeRef.current = await holdWakeLock()
      setRecording(true); setMs(0)
    } catch (ex) { setErr((ex && ex.message) || 'could not start recording') }
  }

  async function stopLive() {
    const rec = recRef.current
    recRef.current = null
    setRecording(false)
    try { wakeRef.current && wakeRef.current() } catch { /* */ }
    wakeRef.current = null
    const blob = rec ? await rec.stop() : null
    if (!blob) { setErr('nothing was recorded'); return }
    await process(blob, 'live')
  }

  function cancelLive() {
    if (!confirm('Discard this recording? It cannot be recovered.')) return
    try { recRef.current && recRef.current.cancel() } catch { /* */ }
    recRef.current = null
    try { wakeRef.current && wakeRef.current() } catch { /* */ }
    wakeRef.current = null
    setRecording(false); setMs(0)
  }

  function pickFile() {
    setConfirmFor(null)
    if (fileRef.current) fileRef.current.click()
  }

  async function onFile(e) {
    const f = e.target.files && e.target.files[0]
    e.target.value = ''
    if (f) await process(f, 'upload')
  }

  async function process(audio, source) {
    setErr(null); setBusy(true); setStage('compress'); setPct(0)
    try {
      const out = await runAudioBrief(audio, 'meeting', {
        onStage: (s, p) => { setStage(s); setPct(p || 0) },
        glossaryExtra: vocabRef.current,
      })
      const fields = { ...out.fields }
      const proposed = parseActionBullets(fields.actions).map((a) => ({ ...a, keep: true }))
      delete fields.actions
      setResult({
        fields,
        notes: null,
        transcript: out.transcript,
        actions: proposed,
        truncated: !!out.truncated,
        meta: {
          source,
          durationSec: out.durationSec ?? null,
          parts: out.parts ?? null,
          gap: out.gap ?? null,
          processed_at: new Date().toISOString(),
        },
      })
      setOrphan(null) // transcribed — the audio is no longer needed, and is not kept
    } catch (ex) {
      setErr((ex && ex.message) || String(ex))
      if (source === 'live') setOrphan(audio)
    } finally { setBusy(false); setStage(null) }
  }

  // Written notes → the same write-up. The model is told it is reading notes,
  // not a recogniser's transcript, so it does not "correct" shorthand as if it
  // were a mishearing.
  async function summarisePasted() {
    const text = pasted.trim()
    if (!text) return
    setErr(null); setBusy(true); setStage('summarise'); setPct(0.5)
    try {
      const out = await summariseText(
        `[WRITTEN MEETING NOTES, typed by a team member — not a speech transcript. Abbreviations and shorthand are deliberate.]\n\n${text}`,
        'meeting', vocabRef.current,
      )
      const fields = { ...out }
      // The route's flags, not fields — see runAudioBrief.
      const truncated = !!fields._truncated
      delete fields._truncated
      delete fields._cut_signals
      const proposed = parseActionBullets(fields.actions).map((a) => ({ ...a, keep: true }))
      delete fields.actions
      setResult({
        fields, notes: text, transcript: null, actions: proposed, truncated,
        meta: { source: 'paste', processed_at: new Date().toISOString() },
      })
      setPasting(false); setPasted('')
    } catch (ex) { setErr((ex && ex.message) || String(ex)) }
    finally { setBusy(false); setStage(null) }
  }

  async function savePastedOnly() {
    const text = pasted.trim()
    if (!text) return
    setSaving(true); setErr(null)
    try {
      await onSave({ fields: {}, actions: [], transcript: null, meta: null, notes: text })
      setPasting(false); setPasted('')
    } catch (ex) { setErr((ex && ex.message) || 'save failed') }
    finally { setSaving(false) }
  }

  function downloadOrphan() {
    if (!orphan) return
    const ext = /mp4/.test(orphan.type) ? 'm4a' : /ogg/.test(orphan.type) ? 'ogg' : 'webm'
    const a = document.createElement('a')
    a.href = URL.createObjectURL(orphan)
    a.download = `meeting-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }

  async function save() {
    if (!result) return
    setSaving(true); setErr(null)
    try {
      await onSave({
        fields: result.fields,
        actions: result.actions.filter((a) => a.keep && a.body.trim()).map(({ keep: _k, ...a }) => a),
        transcript: result.transcript,
        meta: result.meta,
        notes: result.notes,
      })
      setResult(null); setShowTx(false)
    } catch (ex) { setErr((ex && ex.message) || 'save failed') }
    finally { setSaving(false) }
  }

  const setField = (k, v) => setResult((r) => ({ ...r, fields: { ...r.fields, [k]: v } }))
  const setAction = (i, patch) => setResult((r) => ({ ...r, actions: r.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }))

  // ── Review ────────────────────────────────────────────────────────────────
  if (result) {
    return (
      <div style={{ background: '#071B2C', border: '1px solid #06B6D4', borderRadius: 10, padding: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 4 }}>Review the write-up</div>
        <div style={{ fontSize: 11.5, color: '#8A97A9', marginBottom: 10, lineHeight: 1.5 }}>
          Check numbers and directions against the transcript before saving — a reversed setting is the
          one mistake nobody catches by reading. Saving ADDS to anything already in the meeting; the audio has not been kept.
          {result.meta.durationSec ? ` ${hms(result.meta.durationSec * 1000)} of audio, ${result.transcript.length.toLocaleString()} characters of transcript.` : ''}
          {result.notes ? ' Your pasted notes are saved as written in Meeting notes.' : ''}
        </div>
        {result.truncated && (
          <div style={{ color: '#FCD34D', fontSize: 12, marginBottom: 8 }}>
            ⚠ The write-up may be cut short — the meeting was very long. Check the last section against the transcript.
          </div>
        )}
        {result.meta.gap && (
          <div style={{ color: '#FCD34D', fontSize: 12, marginBottom: 8 }}>⚠ {result.meta.gap}</div>
        )}
        {FIELDS.map(([k, label]) => (
          <div key={k} style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 4 }}>{label}</div>
            <AutoTextarea value={result.fields[k] || ''} onChange={(e) => setField(k, e.target.value)}
              style={{ width: '100%', background: '#0A1929', border: '1px solid #1E3A5A', color: '#E2E8F0', borderRadius: 8, padding: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }} />
          </div>
        ))}
        <div style={{ fontSize: 11, fontWeight: 700, color: '#94A3B8', marginBottom: 4 }}>
          Actions to track {result.actions.length ? `(${result.actions.filter((a) => a.keep).length} of ${result.actions.length} selected)` : ''}
        </div>
        {!result.actions.length && <div style={{ fontSize: 12, color: '#8A97A9', marginBottom: 10 }}>No work was handed out in the recording.</div>}
        {result.actions.map((a, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: isMobile ? 'wrap' : 'nowrap', opacity: a.keep ? 1 : 0.5 }}>
            <input type="checkbox" checked={a.keep} onChange={(e) => setAction(i, { keep: e.target.checked })} />
            <input value={a.body} onChange={(e) => setAction(i, { body: e.target.value })} style={{ ...inp, flex: 1, minWidth: 160 }} />
            <input value={a.owner || ''} placeholder="owner" onChange={(e) => setAction(i, { owner: e.target.value || null })} style={{ ...inp, width: 120 }} />
            <input type="date" value={a.due_on || ''} onChange={(e) => setAction(i, { due_on: e.target.value || null })} style={{ ...inp, width: 130 }} />
          </div>
        ))}
        <div style={{ marginTop: 10 }}>
          <button style={{ ...btn, fontSize: 11 }} onClick={() => setShowTx((v) => !v)}>
            {showTx ? 'Hide' : 'Show'} {result.transcript ? 'transcript' : 'pasted notes'}
          </button>
          {showTx && (
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: '#CBD5E1', background: '#0A1929', border: '1px solid #1E3A5A', borderRadius: 8, padding: 8, marginTop: 6, maxHeight: 360, overflow: 'auto' }}>{result.transcript || result.notes}</pre>
          )}
        </div>
        {err && <div style={{ color: '#F87171', fontSize: 12, marginTop: 8 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button style={primary} disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save to meeting'}</button>
          <button style={btn} disabled={saving} onClick={() => {
            const msg = result.notes
              ? 'Discard this write-up? Your pasted notes are discarded with it.'
              : 'Discard this write-up? The audio was not kept, so it cannot be redone without the original file.'
            if (confirm(msg)) setResult(null)
          }}>Discard</button>
        </div>
      </div>
    )
  }

  // ── Record / upload ───────────────────────────────────────────────────────
  return (
    <div style={{ background: '#0A1929', border: '1px dashed #1E3A5A', borderRadius: 10, padding: 12 }}>
      <input ref={fileRef} type="file" accept="audio/*,video/mp4,video/webm" style={{ display: 'none' }} onChange={onFile} />

      {recording ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: '#EF4444', boxShadow: '0 0 8px #EF4444' }} />
          <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, fontSize: 15 }}>{hms(ms)}</span>
          <span style={{ width: 80, height: 6, background: '#0F2030', borderRadius: 3, overflow: 'hidden' }}>
            <i style={{ display: 'block', height: '100%', width: `${Math.round(level * 100)}%`, background: '#10B981' }} />
          </span>
          <button style={primary} onClick={stopLive}>■ Stop &amp; write up</button>
          <button style={btn} onClick={cancelLive}>Discard</button>
          <div style={{ width: '100%', fontSize: 11, color: '#8A97A9' }}>
            Keep this tab open and the device plugged in. Stops on its own at 3 hours.
          </div>
        </div>
      ) : busy ? (
        <div>
          <div style={{ fontSize: 12, color: '#CBD5E1', marginBottom: 6 }}>
            {stage === 'summarise' ? 'Writing up… a long meeting takes a few minutes' : `${STAGE[stage] || 'Working'}… ${Math.round(pct * 100)}%`}
          </div>
          <div style={{ height: 6, background: '#0F2030', borderRadius: 4, overflow: 'hidden', border: '1px solid #1E3A5A' }}>
            <i style={{ display: 'block', height: '100%', width: `${Math.round(pct * 100)}%`, background: '#06B6D4', transition: 'width .15s' }} />
          </div>
        </div>
      ) : pasting ? (
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Paste meeting notes</div>
          <AutoTextarea autoFocus value={pasted} onChange={(e) => setPasted(e.target.value)}
            placeholder="Paste or type the notes as written…"
            style={{ width: '100%', minHeight: 140, background: '#071B2C', border: '1px solid #1E3A5A', color: '#E2E8F0', borderRadius: 8, padding: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
            <button style={btn} disabled={!pasted.trim() || saving} onClick={savePastedOnly}>
              {saving ? 'Saving…' : 'Save notes'}
            </button>
            <button style={{ ...primary, opacity: pasted.trim() ? 1 : 0.5 }} disabled={!pasted.trim()} onClick={summarisePasted}>
              ✨ SSA AI Mistral summarise
            </button>
            <button style={btn} onClick={() => { setPasting(false); setPasted('') }}>Cancel</button>
          </div>
          <div style={{ fontSize: 11, color: '#8A97A9', marginTop: 6, lineHeight: 1.5 }}>
            Save notes files them as written under Meeting notes. Summarise also fills Decisions, Discussion,
            Open questions and Actions — you review it before anything is saved.
          </div>
        </div>
      ) : confirmFor ? (
        <div>
          <div style={{ fontSize: 13, color: '#E2E8F0', lineHeight: 1.5, marginBottom: 10 }}>
            Before you {confirmFor === 'live' ? 'start recording' : 'upload the recording'}: does everyone in the room — including anyone
            from outside the team — know this meeting is being recorded, and have they agreed?
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={{ ...primary, opacity: gateOk ? 1 : 0.5 }} disabled={!gateOk}
              onClick={confirmFor === 'live' ? startLive : pickFile}>
              {gateOk === null ? 'Checking team consent…' : confirmFor === 'live' ? 'Yes — start recording' : 'Yes — choose the file'}
            </button>
            <button style={btn} onClick={() => setConfirmFor(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : `repeat(${isRecordingSupported() ? 3 : 2}, 1fr)`, gap: 10 }}>
            {isRecordingSupported() && (
              <button onClick={() => press('live')} style={big('#EF4444')}>
                <span style={{ fontSize: 18 }}>●</span> Start recording
              </button>
            )}
            <button onClick={() => press('upload')} style={big('#06B6D4')}>
              <span style={{ fontSize: 18 }}>⇪</span> Upload recording
            </button>
            <button onClick={() => { setErr(null); setPasting(true) }} style={big('#A78BFA')}>
              <span style={{ fontSize: 18 }}>📋</span> Paste meeting notes
            </button>
          </div>
          <div style={{ fontSize: 11, color: '#8A97A9', marginTop: 8, lineHeight: 1.5 }}>
            Recordings are transcribed and written up into this meeting, then the audio is discarded — only the text is kept.
            {isMobile ? ' Long recordings process faster on a laptop.' : ''}
          </div>
        </>
      )}

      {blocked && consent && (
        <div style={{ marginTop: 10, background: '#2A1A0A', border: '1px solid #B45309', borderRadius: 10, padding: 10, fontSize: 12, color: '#FCD34D', lineHeight: 1.6 }}>
          {consent.youConsented === false
            ? <>You have not agreed to be recorded in team meetings. Tick “recording consent” in your profile, then try again.</>
            : <>Not everyone in the team has agreed to be recorded yet.</>}
          {consent.pending && consent.pending.length > 0 && <div>Still to agree: {consent.pending.join(', ')}</div>}
        </div>
      )}

      {err && <div style={{ color: '#F87171', fontSize: 12, marginTop: 8 }}>{err}</div>}

      {orphan && !busy && (
        <div style={{ marginTop: 10, background: '#2A1A0A', border: '1px solid #B45309', borderRadius: 10, padding: 10, fontSize: 12, color: '#FCD34D', lineHeight: 1.6 }}>
          The recording could not be written up, and it exists only in this tab. Save it to your computer before leaving the page.
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button style={primary} onClick={() => process(orphan, 'live')}>Try again</button>
            <button style={btn} onClick={downloadOrphan}>Download recording</button>
            <button style={btn} onClick={() => { if (confirm('Discard the recording? It cannot be recovered.')) setOrphan(null) }}>Discard</button>
          </div>
        </div>
      )}
    </div>
  )
}
