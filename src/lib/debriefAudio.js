// Client-side debrief pipeline: an uploaded recording → 16 kHz mono MP3 chunks →
// Scaleway transcription (per chunk) → Scaleway Mistral summary → the section's
// fields. Pure-JS compression (lamejs) so it needs no ffmpeg.wasm / COOP-COEP and
// runs on any browser. Chunked so each upload stays under Vercel's ~4.5 MB body
// cap and each transcription is a short call. Desktop-gated by the caller.
//
// runAudioBrief(file, mode, { onStage }) → { fields, transcript }
//   onStage(stage, pct)  stage ∈ 'compress' | 'transcribe' | 'summarise' | 'done'

const OUT_RATE = 16000
const FRAME = 1152
// One number, used by the chunker AND by the gap report, so a part index can be
// turned back into a position in the recording without the two disagreeing.
export const CHUNK_SECONDS = 300

// ── WAV: parse RIFF, expose a mono int16-scaled sample reader (no full decode) ──
function parseWav(buf) {
  const dv = new DataView(buf)
  if (dv.getUint32(0, false) !== 0x52494646 || dv.getUint32(8, false) !== 0x57415645) throw new Error('not a WAV')
  let off = 12, fmt = null, dataOff = 0, dataLen = 0
  while (off + 8 <= dv.byteLength) {
    const id = dv.getUint32(off, false), sz = dv.getUint32(off + 4, true)
    if (id === 0x666d7420) fmt = { format: dv.getUint16(off + 8, true), ch: dv.getUint16(off + 10, true), rate: dv.getUint32(off + 12, true), bits: dv.getUint16(off + 22, true) }
    else if (id === 0x64617461) { dataOff = off + 8; dataLen = sz }
    off += 8 + sz + (sz & 1)
  }
  if (!fmt || !dataOff) throw new Error('WAV missing fmt/data')
  const ch = fmt.ch, bits = fmt.bits, isFloat = fmt.format === 3
  let read
  if (bits === 16) {
    const n = Math.floor(dataLen / 2)
    const s = (dataOff % 2 === 0) ? new Int16Array(buf, dataOff, n) : new Int16Array(buf.slice(dataOff, dataOff + n * 2))
    read = ch === 1 ? (f) => s[f] : (f) => { let a = 0; const k = f * ch; for (let c = 0; c < ch; c++) a += s[k + c]; return a / ch }
  } else if (bits === 32 && isFloat) {
    const n = Math.floor(dataLen / 4)
    const s = (dataOff % 4 === 0) ? new Float32Array(buf, dataOff, n) : new Float32Array(buf.slice(dataOff, dataOff + n * 4))
    read = ch === 1 ? (f) => s[f] * 32767 : (f) => { let a = 0; const k = f * ch; for (let c = 0; c < ch; c++) a += s[k + c]; return a / ch * 32767 }
  } else throw new Error(bits + '-bit WAV — using fallback')
  return { rate: fmt.rate, frameCount: Math.floor(dataLen / (ch * (bits / 8))), read }
}

// ── Fallback for compressed inputs (m4a/mp3/…): full Web Audio decode (heavier) ──
async function decodeAny(buf) {
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) throw new Error('cannot decode this audio format in this browser')
  const ac = new AC()
  const audio = await ac.decodeAudioData(buf.slice(0))
  const ch0 = audio.getChannelData(0)
  const ch1 = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
  const out = { rate: audio.sampleRate, frameCount: audio.length, read: ch1 ? (f) => (ch0[f] + ch1[f]) * 0.5 * 32767 : (f) => ch0[f] * 32767 }
  try { ac.close() } catch { /* */ }
  return out
}

// lamejs (pure-JS MP3 encoder) loaded once from the CDN — no bundler/COOP concerns.
let _lamePromise = null
function loadLame() {
  if (typeof window !== 'undefined' && window.lamejs) return Promise.resolve(window.lamejs)
  if (_lamePromise) return _lamePromise
  _lamePromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js'
    s.async = true
    s.onload = () => (window.lamejs ? resolve(window.lamejs) : reject(new Error('MP3 encoder failed to initialise')))
    s.onerror = () => reject(new Error('could not load the MP3 encoder (check the connection)'))
    document.head.appendChild(s)
  })
  return _lamePromise
}

// ── Resample to 16 kHz mono + MP3-encode, split into ≤ chunkSeconds pieces ──
async function compressToMp3Chunks(file, { kbps = 48, chunkSeconds = CHUNK_SECONDS, onProgress } = {}) {
  const lamejs = await loadLame()
  const Mp3Encoder = lamejs.Mp3Encoder
  if (!Mp3Encoder) throw new Error('MP3 encoder unavailable')

  const buf = await file.arrayBuffer()
  let src
  try { src = parseWav(buf) } catch { src = await decodeAny(buf) }

  const ratio = src.rate / OUT_RATE
  const outFrames = Math.floor(src.frameCount / ratio)
  const chunkFrames = Math.max(FRAME, Math.floor(chunkSeconds * OUT_RATE))
  const chunks = []
  const frame = new Int16Array(FRAME)
  let enc = new Mp3Encoder(1, OUT_RATE, kbps)
  let parts = []
  let bi = 0, inChunk = 0

  const closeChunk = () => {
    if (bi > 0) { const d = enc.encodeBuffer(frame.subarray(0, bi)); if (d.length) parts.push(new Uint8Array(d)); bi = 0 }
    const tail = enc.flush(); if (tail.length) parts.push(new Uint8Array(tail))
    if (parts.length) chunks.push(new Blob(parts, { type: 'audio/mpeg' }))
    parts = []; enc = new Mp3Encoder(1, OUT_RATE, kbps); inChunk = 0
  }

  const BLOCK = OUT_RATE * 3 // ~3 s of output per tick, so the UI stays alive
  for (let start = 0; start < outFrames; start += BLOCK) {
    const end = Math.min(start + BLOCK, outFrames)
    for (let o = start; o < end; o++) {
      const t = o * ratio, i0 = t | 0, frac = t - i0
      const a = src.read(i0), b = (i0 + 1 < src.frameCount) ? src.read(i0 + 1) : a
      let v = (a + (b - a) * frac) | 0
      frame[bi++] = v < -32768 ? -32768 : (v > 32767 ? 32767 : v)
      if (bi === FRAME) { const d = enc.encodeBuffer(frame); if (d.length) parts.push(new Uint8Array(d)); bi = 0 }
      if (++inChunk >= chunkFrames) closeChunk()
    }
    if (onProgress) onProgress(end / outFrames)
    await new Promise((r) => setTimeout(r, 0))
  }
  closeChunk()
  const durationSec = src.frameCount / src.rate
  return { chunks, durationSec }
}

// A debrief is several chunk uploads in a row over some minutes. Chrome tears down
// in-flight requests when the machine sleeps or the network stack is suspended
// (net::ERR_NETWORK_IO_SUSPENDED) and fetch then rejects with a bare "Failed to
// fetch" — which used to throw away the compression pass AND every chunk already
// transcribed. Retry instead: these failures are transient, and the recording is
// long enough that starting over is the expensive option.
const RETRY_DELAYS = [2_000, 5_000, 12_000, 30_000]

// 5xx/429/408 are the provider having a moment; 400/413 are this request being
// wrong, and retrying those just fails four more times. 504 is excluded on
// purpose — the route only emits it when a chunk blew its own 55 s budget, which
// the same chunk will do again on every attempt.
const retryableStatus = (s) => s === 408 || s === 429 || (s >= 500 && s <= 503)

// If the browser knows it is offline, waiting for it to come back beats spending
// an attempt on a fetch that cannot possibly reach the server.
function waitOnline(maxMs = 120_000) {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); window.removeEventListener('online', done); resolve() }
    const timer = setTimeout(done, maxMs)
    window.addEventListener('online', done)
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function postChunk(chunk, index, prompt) { // exported for tests
  let lastErr = null
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    if (attempt) { await waitOnline(); await sleep(RETRY_DELAYS[attempt - 1]) }
    const fd = new FormData()
    fd.append('file', chunk, `chunk-${index}.mp3`)
    if (prompt) fd.append('prompt', prompt)
    let res
    try {
      res = await fetch('/api/ai/transcribe', { method: 'POST', body: fd })
    } catch {
      // No response at all: sleep/wake, wifi handover, VPN reconnect. Always retry.
      lastErr = new Error(`the connection dropped while sending part ${index + 1} of the recording — check the machine is not going to sleep, then try again`)
      continue
    }
    const j = await res.json().catch(() => ({}))
    if (res.ok) return (j.text || '').trim()
    lastErr = new Error(j.error || `transcription failed (part ${index + 1})`)
    if (!retryableStatus(res.status)) throw lastErr
  }
  throw lastErr
}

// A chunk that comes back with NO WORDS used to be joined in silently, and that
// is one of the ways a transcript ends mid-sentence with nothing to say why: the
// last five minutes transcribed to '' and the text simply stopped at the part
// boundary before it. An empty part can be legitimate — someone stopped talking,
// or the final part is ten seconds of room noise — so this reports rather than
// raises, and names WHICH parts, because that is what makes it checkable against
// the recording instead of a feeling about the box.
export async function transcribeChunks(chunks, onProgress) { // exported for tests
  const texts = []
  const silent = []
  for (let i = 0; i < chunks.length; i++) {
    // No language hint — let Whisper auto-detect (debriefs may be Dutch, English, …).
    // Forcing 'en' on a non-English recording makes it mis-hear the whole thing.
    // No PROMPT either. On the seven Maxi Worlds 2026 recordings (4.8 h) a glossary
    // prompt — with or without the previous chunk's tail — sent Scaleway's whisper
    // into repetition loops in EVERY 5-minute chunk ("A, A, A…", "yeah yeah…",
    // 19–31k characters per debrief), and the topics under the loops were lost.
    // Without it, 0–27% of chunks loop and the content comes back. The team's
    // vocabulary is applied by the summariser instead (glossaryBlock).
    const text = await postChunk(chunks[i], i, '')
    texts.push(text)
    if (!text.trim()) silent.push(i)
    if (onProgress) onProgress((i + 1) / chunks.length)
  }
  return { text: texts.join('\n'), parts: chunks.length, silent }
}

const mmss = (sec) => {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * One sentence naming the parts that produced no words, and where they sit in
 * the recording. Null when every part produced something.
 *
 * The LAST part's end is clamped to the real duration: a 61-minute recording's
 * thirteenth part is one minute long, and reporting it as 60:00-65:00 invites
 * someone to go looking in the recording for audio that was never there.
 */
export function describeSilentParts(silent, parts, durationSec, chunkSeconds = CHUNK_SECONDS) {
  if (!silent || !silent.length) return null
  const end = (i) => (Number.isFinite(durationSec) && durationSec > 0
    ? Math.min((i + 1) * chunkSeconds, durationSec)
    : (i + 1) * chunkSeconds)
  const spans = silent.map((i) => `${mmss(i * chunkSeconds)}–${mmss(end(i))}`).join(', ')
  const which = silent.length === 1 ? `Part ${silent[0] + 1} of ${parts}` : `${silent.length} of ${parts} parts`
  return `${which} came back with no words (${spans}). Either nobody was talking then, or that stretch was lost — the transcript has a gap there, so the summary cannot cover it.`
}

// The display going to sleep is exactly what suspends the network mid-upload, so
// hold a screen wake lock for the run. Best-effort: not every browser has it, and
// the lock is dropped whenever the tab is hidden — take it again on the way back.
// Exported: the meeting recorder holds it for the whole of a live recording.
export async function holdWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock) return () => {}
  let lock = null
  const take = async () => { try { lock = await navigator.wakeLock.request('screen') } catch { lock = null } }
  const onVisible = () => { if (document.visibilityState === 'visible') take() }
  await take()
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    try { lock && lock.release() } catch { /* */ }
  }
}

// Same retry as the chunks: this is the last step after minutes of work, so a
// dropped connection here should not cost the whole transcript.
async function summarise(transcript, mode, glossaryExtra) {
  return summariseText(transcript, mode, glossaryExtra)
}

// Exported for written text that never went through the recogniser — pasted
// meeting notes (Meetings → "Paste meeting notes" → SSA AI Mistral summarise).
// Same endpoint, same retries, same Mistral model as a recording's write-up.
export async function summariseText(transcript, mode, glossaryExtra) {
  let lastErr = null
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    if (attempt) { await waitOnline(); await sleep(RETRY_DELAYS[attempt - 1]) }
    let res
    try {
      res = await fetch('/api/ai/debrief-summary', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transcript, mode, glossary: glossaryExtra || undefined }),
      })
    } catch {
      lastErr = new Error('the connection dropped while summarising — check the machine is not going to sleep, then try again')
      continue
    }
    const j = await res.json().catch(() => ({}))
    if (res.ok) { delete j._ms; return j }
    lastErr = new Error(j.error || 'summary failed')
    if (!retryableStatus(res.status)) throw lastErr
  }
  throw lastErr
}

export async function runAudioBrief(file, mode, { onStage, glossaryExtra } = {}) {
  const stage = (s, p) => { if (onStage) onStage(s, p) }
  const releaseWakeLock = await holdWakeLock()
  try {
    stage('compress', 0)
    const { chunks, durationSec } = await compressToMp3Chunks(file, { onProgress: (p) => stage('compress', p) })
    if (!chunks.length) throw new Error('no audio decoded from that file')
    stage('transcribe', 0)
    const { text: transcript, parts, silent } = await transcribeChunks(chunks, (p) => stage('transcribe', p))
    if (!transcript.trim()) throw new Error('transcript came back empty — was anything recorded?')
    stage('summarise', 0)
    const fields = await summarise(transcript, mode, glossaryExtra)
    // Not a field — the route's flag that the model stopped because it ran out
    // of room. It has to travel separately or it would be saved as a note.
    const truncated = !!fields._truncated
    const cutSignals = fields._cut_signals || null
    delete fields._truncated
    delete fields._cut_signals
    stage('done', 1)
    // durationSec, parts and the gap report travel with the transcript so the
    // panel can state its SIZE. "Is this cut short?" was being judged from the
    // bottom edge of a box, which is what made the same question come back
    // three times; a character count and a part count answer it outright.
    return { fields, transcript, truncated, cutSignals, durationSec, parts, gap: describeSilentParts(silent, parts, durationSec) }
  } finally { releaseWakeLock() }
}

// ── One dictated note ───────────────────────────────────────────────────────
// Same pipeline, 'note' mode: a person talking into a phone rather than a room
// of people. Returns the tidied text, and the raw transcript so the user can
// check it against what they actually said.
//
//   runAudioNote(blobOrFile, { onStage, glossaryExtra }) → { note, transcript }
//
// Falls back to the raw transcript if the tidy-up fails: a note in the user's
// own words is a fine outcome, losing what they just said is not.
export async function runAudioNote(file, { onStage, glossaryExtra } = {}) {
  const stage = (s, p) => { if (onStage) onStage(s, p) }
  const releaseWakeLock = await holdWakeLock()
  try {
    stage('compress', 0)
    const { chunks, durationSec } = await compressToMp3Chunks(file, { onProgress: (p) => stage('compress', p) })
    if (!chunks.length) throw new Error('no audio decoded from that recording')
    stage('transcribe', 0)
    const { text: transcript, parts, silent } = await transcribeChunks(chunks, (p) => stage('transcribe', p))
    if (!transcript.trim()) throw new Error('transcript came back empty — was anything recorded?')
    stage('summarise', 0)
    let note = ''
    try {
      const fields = await summarise(transcript, 'note', glossaryExtra)
      note = (fields && fields.note) || ''
    } catch { /* fall through to the raw transcript */ }
    stage('done', 1)
    return {
      note: note.trim() || transcript.trim(),
      transcript,
      durationSec,
      parts,
      gap: describeSilentParts(silent, parts, durationSec),
    }
  } finally { releaseWakeLock() }
}
