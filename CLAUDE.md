# SSA — notes to self

Short, load-bearing things that are expensive to rediscover. Add to it when
something costs you an hour.

## Where things are

| | |
|---|---|
| the repo | `/Users/wouterverbraak/Code/ssa` — `cd` there before any runbook below |
| a day's footage | `/Volumes/SSK SSD/<YYYYMMDD>/Drone` (the card; quote it, the volume name has a space) |
| event + log files | `~/Downloads`, named `Northstar 76_<yymmdd>_<n>.ev.xml` — **a space, not an underscore** |
| clips out | `~/clips` — ONE outbox, not one folder per day. The Upload tab's watcher is pointed at it once; `clips:day` clears whatever the cloud already holds before each encode |

None of this is reachable from Claude Code's sandbox: no `/Volumes`, no
`~/Downloads`, no `ffmpeg`, no database. Anything touching them is handed over
to run on the laptop, and a migration is handed over as a file to paste into the
Supabase SQL editor. Asking where a path is wastes a round trip — it is here.

## Runbooks

| task | how |
|---|---|
| Put the LENS on photos already in SSA, so SailTrim stops skipping the depth correction | `npx vite-node scripts/photo-lens-backfill.ts -- "/path/to/originals" --date 2026-09-05 --analysed` — add **`--analysed`** or it asks after 19 rows when only 6 were ever measured; a photo nobody measured needs no focal. With no `--tz`/`--shift` it **measures** the clock shift: each row's nearest original, deltas tallied, and one value most rows agree on IS the shift. Whole hours are not enough — 5 Sept is +2h exactly, 4 Sept is **ten seconds**, because a camera clock set by hand is not on the hour. It only says "these are not the right files" when no shift is shared by even two rows. Matching is on the EXACT second (`--tol 0`): both sides came from the SAME EXIF field, so slack only invents ambiguity — a 2 s window pulled in 34 originals spanning a 109→118 mm zoom. Each frame also reports what it was MEASURED on, by backing the focal out of the range its annotation stored, so the output is a list of frames to REDO. Why it matters: the focal turns a scale into a RANGE, and without one the depth correction and ψ's effective separation are **skipped, not approximated**, while the frame still produces numbers. Its PRESENCE is worth ~10 % on N76's boom; its precision is worth 3.5 % of that, so 114 vs 118 is a few mm and a blank box is ~150. It cannot come from the cloud copy — those are re-exports with the EXIF **stripped**. `media:upload` records it at import now, so this is only for what is already up |
| Upload a day's / a week's photos, and speed-team compilations + documents | `npm run media:upload` — **read [docs/uploading-a-days-media.md](docs/uploading-a-days-media.md) first** |
| Re-upload cloud logs whose positions were rounded to 2 dp | `npx vite-node scripts/cloud-log-reupload.ts` — use `--mode patch`, never `reduce` |
| Add lidar from Expedition lidar logs to stored phase stats | `npm run lidar:import -- "/Users/wouterverbraak/Downloads/oppositetack-log-20260928-104405.1s_clean_LSB.csv"` then `--write`. **The lidar is only in the `_LSB` log variants.** The plain `oppositetack-log-<date>.1s_clean.csv` for the same day has NO lidar columns and is skipped — two of those were imported hopefully before anyone noticed the filename was the whole signal. As of 15 Oct 2026 the LSB days are **26, 28 and 29 Sept**; 26 Sept is Main only, 28 and 29 carry Main AND Jib. It merges onto whatever phases that day already has, so **build the phases first** — and run it AFTER any `stats:backfill`, whose own header warns that a naive recompute wipes the lidar off every day it touches (`carryLidar()` is what stops it). **Validating photographed twist needs a day with BOTH an LSB log and stern shots, and as of 15 Oct only 26 Sept has both** — 27 Sept has three good frames and no lidar log, 28 Sept has Main+Jib lidar and no usable stern shots, 29 Sept has lidar and no photos. So the jib has never been checked against lidar at all. Worth shooting stern shots on any day the lidar is running, square astern if possible (ψ ≈ 0 is where the depth term drops out and the frame is exact) and with the boom or clew in frame, since that is the twist datum |
| Put a boat's rig model (SailTrim dimensions) in `boats.rig_model` | `npx vite-node scripts/rig-model-seed.ts --boat "Northstar 76" --merge --write` — **`--merge` matters**: without it a boat that already has a stored model is "left alone", so a new measurement never lands. With it, each dimension keeps whichever value is better attested (a designer datum beats a tape). Add **`--supersede`** when a stored value claims a provenance it never earned — the tab stamps `designer` on any typed depth — and an EQUAL claim then goes to the curated model in `rigModel.ts`. It resolves ties only; a better-attested stored value still wins, and a stored reference the code has never heard of is kept |
| Add a RIVAL from its IRC certificate, so SailTrim can measure it | `irc-rigmodel.ts -- <cert.pdf> --out <dir>`, then `rig-model-seed.ts --boat <name> --from <dir>/<boat>.rigmodel.json --create --team <team> --write` |
| Say which boats are IN a photo, so frames are searchable by rival | `npx vite-node scripts/subject-boats-backfill.ts --write` (fills `photos.subject_boat_ids` from sail-geometry measurements) |
| Measure a boat's target DEPTHS from several stern shots (kills the ±2500 mm guess) | `npx vite-node scripts/sailtrim-triangulate.ts --boat "Northstar 76" --around 2026-09-27T11:43 --write` — needs 3+ frames seconds apart, each with a measured ψ. A depth is stored on its own UNCERTAINTY, not on the camera's spread: **σ = residual × 1/sin(span)**, because D comes out of the difference between views divided by sin(span), so a millimetre of marking error becomes 7 mm at 8°, 8 mm at 7.2°, 14 mm at 4°. Default bar ±250 mm (`--max-depth-sigma`), which keeps a stored depth's own contribution — d·sinψ — around 26 mm at ψ 6°, and is 6-10× better than the ±1500-2500 mm guesses it replaces. The old 8° bar was never derived: it was the spread of the first set that worked, and that spread was itself ~10 % inflated by the ψ bug, so the set that defined it no longer met it. A span also says nothing about agreement — 9° fitting to 40 mm is worse than 5° fitting to 3 mm. The residual is floored at 5 mm first: three views over two unknowns leave ONE degree of freedom, so a tiny rms is luck as much as accuracy. **Two views are refused outright** — their residual is zero by construction, so the sigma would come out at the floor and claim to be the best number in the table. **ONE TACK and ONE SCALE REFERENCE per solve**: `--around` matches the CLOCK, so a window can straddle a tack, and the stored mm is leeward-positive, which makes two tacks a boat fitted against its own mirror image. It now drops the minority tack and names it. Mixing scale references is not invalid in the same way but a reference whose depth is wrong scales ψ, and the solve absorbs that into the DEPTH — on Baraka, 101 % of her E off P against 88 % off the stern rail, residuals of 7 and 12 mm, and the mixed set worst of all at 74 %. **`--exclude 08:22:06`** drops a frame that cannot be fixed, e.g. one where P's upper black band is out of shot. Read the frame list before the numbers: four separate single-frame faults have spoiled sets here (a mis-marked P scale reading a 110 m range beside neighbours at 33, a ψ solved against the wrong baseline, a frame shot mid-tack, and a boom clicked 600 mm further forward along the spar) and every one of them produced a small residual |
| Put a sailmaker's batten sheet on a mainsail's card | `npx vite-node scripts/batten-card-import.ts --sheet northstar76-im2-2026 --write` — the sheet is transcribed IN the script, so v6 is a diff |
| Trim + compress a day's drone/RIB footage into clips | Upload the event file to SSA, **correct the tags there**, then `npm run clips:day -- YYYY-MM-DD` and `--write`. SSA's starts, top marks, gates and finishes are what it cuts on; the event file supplies only the venue offset, the day's bounds and the tacks/gybes. Add `--practice HH:MM:SS` for a practice gun — its start is cut, the milling about after it is not. |
| Add the race's tacks and gybes afterwards | the same `clips:day` line plus `--turns` — identical windows, so finished clips are skipped and only the manoeuvres encode |
| Upload the clips | Upload tab → **Watch clips**. Point it at `~/clips` once; the folder is remembered, so afterwards it is one click and no file dialog. Clips go up as the encoder finishes each one, overlapping the encode — start it while `clips:day --write` is still running. |
| Review the day's drone footage off the card, and tag what is worth keeping | Tags tab → **Review footage**, point it at `<YYYYMMDD>/Drone` on the SSD once. It plays the camera's own `.LRF` proxies (720p, ~1/30th the bytes, written by the drone at record time), HOLD the track to seek there, **G** drops a Grab video tag on the frame being watched. Chrome/Edge only — Safari has no folder picker. Nothing is copied or uploaded; the cutter still cuts the 4K original |
| Check the timeline's times against the clips' own filenames | `npm run clips:check -- YYYY-MM-DD` — read-only; `--write` corrects the rows. The Videos tab reads this device's local record, the TIMELINE reads the cloud row, and the row is written once at upload and never again — so a clip uploaded before its timestamp probe settled keeps its provisional start (the encode time) for ever. Only clips whose NAME carries a stamp can be checked; for a RIB camera that names files `GX010041.MP4`, re-save the start time in the Videos tab instead, which pushes the local record to the row |
| Show where the drone was filming, on the track | `npm run drone:coverage -- YYYY-MM-DD --write` (or `--all`) with the drive connected. Light green = footage exists, dark green = already cut. Needs the venue offset: the session's stored one, else `--tz <hours>` — **the venue is not always the Med.** `2` is CEST (Porto Cervo, St Tropez); the UK is `1` in BST and `0` in GMT, and a day sailed in the UK with `--tz 2` is shifted an hour |
| Tell SSA what a boat's Expedition calls a channel (log-profile aliases) | `npm run log:profile -- --boat "Baraka GP"` then `--write`. Only for channels the built-in defaults miss OR get wrong — Baraka's header gives 44 fields with no profile at all, and needs five. One of the five CORRECTS a mapping rather than adding one: Baraka's `Forestay` channel is the pin LOAD, so the default alias took it into `forestay` (the length/rake reading) and showed a plausible number of the wrong quantity. Naming `forestay: FStayLen` and `fstyPin: Forestay` together is what separates them, and changing either alone puts the load back under the rake. Add `--against <logfile>` to resolve the aliases against a real header first: an alias that matches nothing is a typo whose only other symptom is a field that stays empty for ever. The transcriptions are in `src/lib/boatLogProfiles.ts`; it stores to `boats.specs.log_profile`, which `/api/boats` sends to the Upload tab |
| Find out why the TAGGER shows no tacks, gybes or roundings for a day | `npm run tagger:check -- --date 2026-10-09 --boat "Baraka GP"` — read-only, no `--write`. Runs the app's own `detectDay()` against the stored log and names which of the four causes it is: no rows, no `twa`/`bsp` (a log-profile gap), TWA logged 0-180 so nothing ever changes sign, or nothing above the 6 kn floor. It also sweeps minBsp, which separates "it was light" from "it is broken". **A race START no longer needs an event file**: `TmToGun`, the log's own countdown, is carried onto the row as `tmGun`, and `utc + tmGun` IS the gun (`src/lib/tagging/gunFromLog.ts`). Every row of the sequence names the same instant, which is what makes it self-verifying — a countdown running the other way, or a timer left frozen, names a different instant every row and is refused rather than guessed at. The derived guns also SHAPE the day: without them segmentDay leaves one undivided "Session" and every tag in it is filed under nothing. The day's two ends and sail changes still need the file. And detections are INVISIBLE until synced: the track and the list draw stored tags, and the Sync bar is what turns one into the other |
| Find out which of a day's log channels went BLANK but kept being logged | `npx vite-node scripts/log-frozen-check.ts --date 2026-10-11` — read-only, nothing to `--write`: the readings were never recorded. **Baraka's instruments blanked for periods** (Wouter, 15 Oct: "we had instrument issues with them going blank"), and a blanked channel keeps being written at its LAST value, which is worse than a gap because everything downstream treats it as a reading. On 11 Oct `twa/tws/awa/aws/twd/vmg` all held exactly 08:21:00's values until 08:26:30 — **five minutes, 152 rows, across a tack** — then twa jumped 100° in one step. **HEEL is the witness**: it is directly sensed off the IMU, not calculated from the masthead, so it keeps going no matter what — it tracked that tack through 26.7°, and it is the only reason anything noticed. So the test is a channel bit-identical for longer than a helmsman holds it WHILE heel proves the boat was moving; the script says `DEAD FEED` when heel moved and `may just be steady` when it did not (bsp = 0 for ten minutes with the boat stopped is not a fault). What it cost: SailTrim takes the TACK from the sign of that stale twa, so 08:26:25 was measured as port when the sails were on starboard — **flipping the sign of every millimetre on the frame**, and then, because the triangulation drops the minority tack, cutting that set from four frames spanning 8.7° to three spanning 4.2°. It also means manoeuvre detection reports a tack where the FEED RESUMED, not where the boat turned, and a phase mean across the span averages one value repeated. Three wrong explanations preceded this (a mid-tack TWA sample, instrument lag, a mis-matched enrichment row); only two sensors that fail independently, side by side, show it |
| Find a tag that was pressed and never appeared | `npm run tags:find -- --slug race-finish --boat "Baraka GP"` — read-only. A tag carries TWO times and nothing keeps them in step: `t0` (when the button was pressed, always right) and `session_date` (**the day the app happened to be showing**). Press a tag on a phone showing yesterday and it is filed under yesterday — stored, correctly timed, never rejected, invisible on the day it belongs to. 0095 refiled a batch of these but only the FUTURE-dated ones, because a tag filed a day EARLY is indistinguishable from a legitimate tag in a session that ran through local midnight. This lists every tag with where it is filed against where its `t0` says it belongs. An empty list means the press never reached the database at all, which is a different problem. A third cause: the tagger OPENS ON TODAY, so tagging an earlier day's race on the phone files it under today at the moment you pressed it — `t0` and `session_date` agree, both are wrong, and no check can tell. Pick the day FIRST, then press on the track, where a press means the moment you are pointing at. A press is now clamped to the day's own data window (`src/lib/tagging/pressAt.ts`), and a day with no log and no video says so before you press |
| Join a day's Expedition log that came off the card in PARTS | `npm run log:merge -- "/Volumes/SSK SSD/<folder>"` then `--write`. Text-level join, bytes preserved; refuses parts whose headers differ |
| Watch an encode | `node scripts/clip-progress.mjs ~/clips --watch` — only after `--write`; it needs the `manifest.json` the encode writes. A finished run renames that to `<YYYYMMDD>.manifest.json`, which is what `--full-res` replays. |
| Work out why a boat that EXISTS does not appear in the app | `npx vite-node scripts/boat-access-check.ts --email <you> --boat "Baraka GP"` — read-only. Every script here uses the service key, which is blind to RLS, so a boat can be present and correct and still invisible. It checks `has_boat_access`'s four conditions one at a time; the usual culprit is a membership scoped to ONE boat, which hides every other boat in the same team and looks entirely normal |
| Find why one target reads differently on two frames of the SAME trim | `npx vite-node scripts/sailtrim-frame-dump.ts --date 2026-10-11 --target boom --why` — read-only. Prints every frame's stored annotation side by side, then takes each millimetre apart into its four inputs: the clicked pixel, the mm/px at that target's depth, the **ψ term** (`d·sinψ·cos heel`) and `1/cos ψ`. The ψ term is the one that bites — on a clew at E it is 107 mm at ψ = 1.1° and **482 mm at ψ = 5.0°**, so an answer of 310 mm can be mostly correction. The `from` column says whether ψ was MEASURED off a marked centreplane baseline or **inferred** from heel foreshortening, which `psiFromHeelShortening` itself documents as indicative only and "not for correcting anything" — an inferred ψ also has no SIDE, so its sign is not pinned by the photograph. Reasoning about two numbers on a screen produced three wrong explanations here before this existed |
| Put the day's TWS/TWA on sail scans filed as "TWS unknown" | `npx vite-node scripts/sailscan-conditions-backfill.ts --boat "Baraka GP"` then `--write`. **TWO causes, not one.** The import leaves `tws_kn`/`twa_deg` NULL on purpose (the report's own wind is wrong on at least one page) for the log to fill — and nothing filled it. AND the scans carry **no `session_id`**, so nothing could find the day's log to fill it from: `enrichScan` derives a 120 s window average perfectly well, but it is PURE and the caller hands it the rows, which in the browser come from IndexedDB — so the panel shows a TWS to whoever imported that day's CSV and "unknown" to everyone else. The same trap as a photo's instrument data. This reads the CLOUD log instead and stores the answer where every reader sees it, setting `session_id` too, which is what lets the app re-derive point-of-sail and sails-up for itself. It **drops rows where the wind feed was DEAD** first (`frozenReport`, heel as the witness): Baraka's instruments dropped out on 10-11 and four of her scans sit at 08:27-08:32, so a window centred there reaches back into a blanked span — 193 rows, and it moves 08:27 from 4.8 to 4.5 kn. Only the WIND channels count for that, and only spans heel says are dead: `bsp`/`vmg` held at exactly 0 for 698 rows on 10-10 is a boat lying in a swell, and dropping those rows threw away a fifth of the day's live wind readings. Uses `computeScanWindow`, the app's own function, so the two cannot drift |
| Import a **Sail Vision** sail-scan report (Baraka's analyst — one A4 page per scan) | `npx vite-node scripts/sailscan-import.ts -- ~/Downloads/<report>.pdf --boat "Baraka GP" --tz Europe/London` then `--write`. A third report format beside North's and thesailcloud's, auto-detected on "Sail Vision analysis report". **Only the SHAPE is imported** — draft, camber, entry, exit, twist per stripe, plus the trimmer's notes. Every instrument on the page (boat speed, wind, upwind angle, runner and tack load) is left out because the log has better, and the report's wind is actively wrong on at least one page ("Boat speed 8.6 kn Wind strength 0.0 kn"); `tws_kn`/`twa_deg` stay NULL so the log fills them. **The stripe heights are not in the report**: Baraka's are 25/50/75 (3-stripe jib) and 25/50/75/87 (4-stripe main) counted FROM THE BOTTOM, applied by convention and flagged `stripe_pos_from_convention`. **Photos come in with the scans** — one per page, image *i* onto scan *i*; that needs `BUNNY_STORAGE_WRITE_KEY` in `.env.local` (the read/write zone password — `BUNNY_STORAGE_API_KEY` is read-only and 401s), and the script says so plainly when it is missing rather than importing silently without pictures. Add **`--backfill-photos`** to attach them to scans ALREADY in the table, matched on image name + capture time, so a set imported before the photos could be read needs no delete-and-redo. `--tz` is load-bearing — "Captured 09:51" is venue-local, Baraka's October days are UK (BST), **not** the Med default. The report's own `Twist (total)` equals the sum of its pairwise twists, so it checks the parse: a dropped stripe row turns a 4-stripe main into a plausible 3-stripe one and ONLY that arithmetic notices. Needs `0100_sail_scans_sailvision.sql` pasted first, or the insert is refused on the `source` CHECK |
| See what a day's debrief ACTUALLY has stored, when the screen and the save disagree | `npx vite-node scripts/debrief-stored.ts --date 2026-10-09 --boat "Baraka GP"` — read-only. Prints length and the last 200 chars per field: ending mid-sentence means it was cut on the way IN, ending cleanly means it saved and the DISPLAY is at fault |
| Re-run a debrief SUMMARY without re-recording or re-transcribing | `npx vite-node scripts/debrief-resummarise.ts -- <transcript.txt> --mode debrief` — the transcript is the expensive part and is usually already complete; only the summary stops short. Calls the same `summariseWithContinuation` the route does, so the two cannot drift |
| See what the sail-media **Lidar column** will show for a day, and why a cell is empty | `npx vite-node scripts/sailmedia-lidar-check.ts --date 2026-09-26` — read-only. A cell needs three things at once (a head reported, the sail was up, the phase fell in a band); this says which one is missing without opening every sail |
| Check a day's photographed sail shape against the LIDAR at the same second | `npx vite-node scripts/sailtrim-vs-lidar.ts --date 2026-09-26` — read-only. The twist DIFFERENCE between two stripes is the check (a common zero cancels). **KND's lidar twist is referenced to the FOOT**, measured not assumed: on 26 Sept 10:25:33 (ψ = 0.00°, where the depth term drops out so the frame is exact) the main's foot-referenced twist at 25 % is −2.26 − (−5.15) = **2.89° against KND's 2.87°**, where the same pair read as angles to the boat's MIDLINE is 5.13° apart — and that gap IS the clew angle. So `angleRows` converts the photo side to the foot basis, from the annotation's `twistFromFootDeg` or its clew chord, and reports which in `basis`. **It also checks that the stored phases are THIS DAY'S.** `session_phase_stats` is keyed by date but holds epochs, and two rows are duplicates of a neighbour — 27 Sept holds 212 phases that are 29 Sept's, 3 Oct holds 276 that are 2 Oct's. Time-of-day printing hides it completely: 27 Sept reads "phases 10:35→13:49, shutters 13:43" and then every frame's nearest phase is 161,509 s away, which is 1.87 days. **Never shift the epochs to line up** — that compares one day's photographs against another day's sailing; rebuild the day or delete the row. A day-mismatch is silent in both directions: a time-matched lookup finds nothing (reads as "the camera was out at the wrong time"), and anything using the day's phases without time-matching gets the other day's conditions. `phase-stats-day-audit.ts` (next row) audits every row for this and repairs it |
| Find which stored frames were measured on a datum that has since MOVED | `npx vite-node scripts/sailtrim-audit.ts --stale` — read-only, no `--write`. It names the frames and the size of the shift; the redo itself is the **Redo N frames** panel the Photos tab offers on that day, which drives SailTrimTab offscreen — the app is the only implementation of the maths. By hand it is Photos → frame → **Edit points…** → Save to photo; note "📐 Analyse sail geometry" is shown only on a frame with NO geometry, so on the very frames that need redoing it is replaced by the card's `Edit points…`. Re-saving needs no re-clicking: `restoreFrom` puts the marks and the choices back and every number is recomputed from them |
| Check that every `session_phase_stats` row holds ITS OWN day's phases | `npx vite-node scripts/phase-stats-day-audit.ts` — read-only; repair with `--repair rebuild --write` (or `--repair delete --write`). A row is keyed by `date`, the phases inside it carry their own epochs, and nothing but this made the two agree. Of 37 stored days **three** held a neighbour's array — 09-06 holding 09-08's 263 phases, 09-27 holding 09-29's 212, 10-03 holding 10-02's 276, each byte-identical to that day's own row, each at **1.0 s** (so from a device's FULL log, not the cloud copy) and each with a `session_id` pointing at the RIGHT day: the route was fine, the browser posted the wrong body. **DUPLICATE vs MIS-STAMPED is the whole point**: a duplicate's day has its own identical row, so the row is redundant and can go; a mis-stamped row is the ONLY copy of that day's phases and is never touched. **Never shift epochs to line up** — the epochs are right, the filing is wrong, and moving them compares one day's measurements against another day's sailing. `--repair rebuild` recomputes the row's own day from the cloud log and only deletes when there is none; it also refuses when the SESSION's log is itself another day's. The 13 **empty** rows it lists are a different thing — a day whose log produced no event-file phases, which blocks nothing |
| Refit the MEDITERRANEAN MOS specs (incl. the regime split) | `npx vite-node scripts/mos-med-refit.ts` then `--write`. Truth is the calibrated masthead wind extracted by the separate **wind-verification** project (`~/Documents/Claude/Projects/Smart Sailing Analytics/wind-verification/obs_<venue>.csv` — 261, 445 and 417 ten-minute vector-averaged bins over 2-3 regattas each), PLUS this season's from `med-obs-phases.ts` (row below), which it picks up automatically from `…/wind-verification-2026/` and `--no-2026` excludes. That first extraction is the expensive part and is reused read-only; nothing writes to that directory. **The 30.0 m in every obs row is extract_obs.py's DEFAULT, not a measurement** — Northstar 72's masthead is 32 m and Northstar 76's is 35 m, and since the forecast is interpolated to `mast × cos heel`, a 30 m label asks the model for less wind than the instrument saw and books the difference as a model deficit. The script corrects a declared 30.0 to 32.0 on the way in and leaves any other value alone; 2026's rows carry 35.0 themselves. It is worth 0.55-1.3 % of wind, and `--eval-at target` measures the alternative (read the model at the app's 30 m instead of the instrument's height): the two agree to 0.03 kn everywhere, so the height is a nuisance parameter and the original design is kept. It reproduces `mos.py` deliberately — the 3×3 lattice over each venue's bbox, bilinear in u/v to the BOAT's position, the heel-reduced evaluation height (30 m × cos heel), the two-stage forms (base `a·x+b`, then the harmonic or the shrunk sector offsets on its residual, k = 8), leave-one-REGATTA-out CV and the 70 % sector-agreement guard — so its numbers are comparable with the JSONs that shipped. **Three things it does NOT reproduce, each for the same reason (fit what will be APPLIED):** the level ladder is the app's per model, not every level Open-Meteo returns; a single-level model is lifted by the app's marine log law, not a 0.11 power law (1.088 against 1.128 at 9 kn — the old fit was handed 3.6 % more wind than the app ever shows); and `cell_selection` is the app's. **The ladder now offers BOTH a sector and a diurnal term together** (`sector_diurnal`), which the original pipeline never fitted — it gave one or the other, so a venue whose error depends on direction AND time of day could only be given half a correction. The band offsets are fitted on what the harmonic leaves behind, sequentially, so a sector that happens to blow at one time of day cannot absorb the time-of-day signal. Having tried it, the Med venues' CV still picks the simpler forms — that is an answer, not an omission. **Read the BAND SUPPORT table it prints**: a regatta is a week and a week of Mediterranean weather is often ONE sector, so St Tropez's 2026 regatta is 40 bins ALL in E-SE and contributes nothing to NW or S-W, whose offsets come entirely from 2023 and 2025 — 18 bins for NW in the whole archive, shrunk 31 % toward the global residual by the k = 8 rule. The table is per MODEL, because a band is assigned from the model's own direction. And watch `fitted_hours_local`: a regatta is sailed 10-17 h local, so a 24 h harmonic is constrained over seven hours and extrapolated across the other sixteen, including the morning people plan on. It is bounded (±2.3 kn at Sorrento) but it is an extrapolation, and the script prints what the form bought over the plain bias — **0.14 % for Sorrento's ecmwf**, which is a poor trade and worth revisiting. It enforces the same two bars as `mos-fit.ts`, which the original did not: the gain must hold in EVERY held-out regatta and clear 2 %. **And a THIRD bar as of 28 Oct 2026 — the TAIL** (`src/lib/mosFit`): a form must keep >= 90 % of raw's strong-wind hits and not worsen the top bin's mean error by more than 2 kn, with both levels read off the venue's own distribution by `pickTailBars`, never chosen. It refuses what rmse cannot see. **Read the fixed point, not the slope** — `a < 1` rotates the forecast about `x* = b/(1-a)`, so Sorrento's icon_eu at a 0.76 slope LIFTS its whole range (x* = 20.4 kn, above anything that venue blows) while Porto Cervo's ecmwf at 0.70 takes 3.2 kn off at 20 (x* = 9.2); the script prints both. Where the least-squares pick fails the tail it then tries the same three forms with **the slope pinned at 1** (`c_bias_scale` etc., stored as the ordinary type with `a: 1`, so the app needs no change) and ships that if it clears every bar. `--cell nearest` reproduces the old input for comparison; caches under `$TMPDIR/ssa-mos-med-cache`, and a truncated cache entry is now dropped and re-fetched rather than throwing — that failure once dropped AROME from a whole run with one line of output |
| Build THIS SEASON's Mediterranean obs from Northstar 76's logfiles | `npx vite-node scripts/med-obs-phases.ts` then `--write` — writes `obs_<venue>_2026.csv` to `~/Documents/Claude/Projects/Smart Sailing Analytics/wind-verification-2026/`, which `mos-med-refit.ts` then picks up. Source is the `oppositetack-log-<YYYYMMDD>-*.1s_clean.csv` exports in `~/Downloads` plus the matching `Northstar 76_<yymmdd>_*.ev.xml`. **Only the SELECTED PHASES** — the event file's `<phase>` blocks, 30 s each with their own sailing mode and leg, parsed by the app's own `parseXmlEvents` so the two cannot disagree about what a phase is. Three things it measures rather than assumes: the file clock is **venue-local** (checked by POSITION against the same day's cloud session — 0 m apart at +2 h, 1.5-14 km at every other half-hour, and the event file's own `<utc_offset><log_file hours="2">` agrees); it uses **GWD/GWS, ground wind**, because the forecast is earth-referenced and GWS runs **1.8-2.0 kn above** the water-referenced TWS the cloud copy carries, so the convenient source would have biased this season's block 2 kn light; and directions are **magnetic**, corrected by the event file's own `<magvar>` when it is 1-6 E. A day that exists only as an `_LSB` export is **skipped, not substituted** — that shape has TWD/TWS and no GW. A day needs 3 bins and a bin 120 samples, which is what drops 9 Sept (one selected phase, 122 samples, and the one file whose offset had to come from `<event_file>`). Yield: Porto Cervo 76 bins over 5 days (14 of them over 20 kn, to 26.3) and St Tropez 40 over 3 |
| Fit a venue's MOS wind correction against a lighthouse | `npx vite-node scripts/mos-fit.ts -- --venue viksfjord --station SN29950 --holdouts SN27500,SN30235` then `--write`. Fits at **10 m**, where the truth is, and the spec carries `fit_height_m: 10` so `correctedWind30()` corrects BEFORE lifting to 30 m — a 10 m-fitted intercept applied to a 30 m value is wrong by the lift ratio, largest on exactly the stable mornings where it matters. Leave-one-year-out with a 48 h buffer, because the hourly series' lag-1 is 0.93 and 22,820 hours behave like ~900 independent ones. The ladder is raw → `a·x+b` → + diurnal → + sector → both, chosen by the one-standard-error rule on nEff plus twenty effective samples per parameter. **A model that fails a bar is written as `raw` with the measurement beside it** (`not_shipped`), because the spec outlives the console. `--months` tests a SEASON window as its own arm, held out on the same hours as the year-round arm: it must beat it by more than one standard error to be stored, and as of 27 Oct 2026 nothing does — the thermal signal is real at Gullholmen (1.25 kn swing through a summer day against 0.50 the rest of the year) but **collinear with direction**, so the sector offsets already carry it. Writing the JSON does NOT ship it; it has to be registered in `SPECS` in `mos.js` |
| Route a race in 20 years of ERA5 (elapsed-time spread + TWA×TWS table) | `.venv/bin/python scripts/routing/era5_fetch.py --gpx <course.gpx> --start 2026-10-17 --days 6 --window 15 --years 2006-2025 --out ~/routing/<race> --write`, then `npx vite-node scripts/route-climatology.ts -- --data ~/routing/<race> --gpx <course.gpx> --polar <boat.pol> --start "2026-10-17 11:00" --mast 35 --window 15 --every 48 --convergence`. **The venv first** (`python3 -m venv .venv && .venv/bin/pip install -r scripts/routing/requirements.txt`) — Homebrew's Python has no `pip` and refuses global installs. `--window 15 --every 48` is Wouter's standard study: 16 starts a year from -15 to +15 days, same local clock time, ~320 routes; the interval resamples whole YEARS because a year's starts share its regimes. Both commands need the SAME `--window`. An ocean leg needs `--cell 4 --max-nodes 1500000` for the grid (Transpac at 2 nm is ~1.7 M nodes). **The polar is sailed at 95 % by day and 90 % in the dark by default** (Wouter's standard, 24 Nov 2026), switched on the sun's altitude AT THE BOAT (`daylight.ts`); `--day-factor 1 --night-factor 1` routes the raw polar. **`--mast` is the polar's reference height and the largest single setting** — a designer's VPP is usually 10 m, a polar from the boat's own masthead is the masthead; 10→32 m is +9 % neutral, +20-30 % stable. Both routers solve the arrival at each mark exactly from every front point; the naive "first isochrone that reaches it" rule was measured 1.3-5.7 % late on a 330 nm course, compounding per mark. Isochrone pruning, not the step, is what the answer converges on — sectors are 0.5 nm wide at half the leg, because fixed 1° sectors got WORSE as the step was refined. Grid (2 nm, 32 dir) and isochrone agree to ~0.5 %; read `--convergence` before the results. **Isochrone defaults are 90 min / 2 nm** (26 Nov 2026; were 30 / 0.5): ERA5 is 0.25° hourly, and on 8 Transpac starts it moved the mean -0.06 %. Add **`--workers 4`** to route the years in parallel processes (identical routes; each holds one year's wind, so 4 is the most an 8 GB laptop should run). **The router honours the polar's tabulated VMG targets** (26 Nov 2026): plain PCHIP was flat at the run target and put Ryujin's downwind optimum at 153° against the file's 145.7°, so every study before `results-v2` sailed its runs ~7° deep and fast. **`--sailchart <file>`** adds hours per sail, a bar chart and the crossover chart itself to the report — SSA's chart JSON (Boat → Sail chart, `boat_sailcharts`; Ryujin's is saved as `~/routing/ryujin-sailchart.json`) or Expedition XML. Time outside every shape is counted with the sail on the chart's VMG EDGE at the same TWS (deeper than downwind VMG → the downwind-edge sail, tighter than upwind → the upwind-edge sail) and hatched: Ryujin's chart stops at **148° TWA**, and both her ocean studies spend ~45 % of their hours deeper than that. For a study already routed, `npx vite-node scripts/route-sail-hours.ts -- --results <dir> --sailchart <file> --polar <the study's polar>` reads the saved TWA×TWS tables instead — no re-route; it writes `<report>-sails.html`. **The time tables are shown FOLDED onto the VMG targets** (Wouter, 26 Nov): time deeper than the downwind target or tighter than the upwind one, per TWS row, is counted in the target's box (`foldToTargets`), and the sails are read off the folded table; the raw table stays in `summary.json` and `table-<m>-pct.csv`. Design + research: `docs/weather-routing-climatology-2026-11.pdf` |
| Read a sail's DRAFT % from the same set (run the triangulation first) | `npx vite-node scripts/sailtrim-camber.ts --boat "Northstar 76" --around 2026-09-27T11:43 --sail main --station stripe50 --write` — `--write` puts the answer on every frame in the set |

All of these are dry-run by default and need `--write` to do anything. They read
`.env.local` and must run **outside** Claude Code's Bash sandbox.

The clip script is the same: it wants the card mounted and `ffmpeg` on the path,
so it only ever runs on the laptop. Neither the footage nor `/Volumes` exists
inside the sandbox, and nor does the database — a migration is always handed
over to be pasted into the Supabase SQL editor.

Its selection is worth knowing before you wait on an encode. A start is never
merged with anything; roundings merge with each other; a `--at` moment or a
tack inside one of those is DROPPED rather than cut twice. A window the drone
split a recording through comes out as ONE clip: the pieces are cut per file, as
they must be, then concatenated (`--no-join` keeps them apart, `--join SEC` sets
the seam). `--racing` keeps only what falls between a gun and its `--finish`, and
the window is half-open, so a
windward finish — which Expedition records as one more top-mark rounding — does
not come out as a lap that never happened.

## Hand over the CLI, every time

Nothing in this project runs inside Claude Code's sandbox — no card, no
`ffmpeg`, no database, no browser with the real session in it. So the deliverable
of almost every piece of work is a COMMAND Wouter pastes, not a description of
one. Give it complete and copy-pasteable, with the `cd` in it, whether or not he
asked: "pull and redeploy", "run the dry run", "check the clips" all mean the
same thing — the exact line.

| | |
|---|---|
| pull | `cd /Users/wouterverbraak/Code/ssa && git pull` |
| local dev, after a pull that adds a route | `rm -rf .next && npm run dev` — a running dev server has already built its route manifest and serves stale chunks for a new one |
| production | nothing to run. `vercel.json` has no deploy hook; Vercel builds from `main` on push. Then hard-reload the tab (Cmd-Shift-R) — a warm tab keeps the old client bundle and the fix looks unshipped |
| before pushing | `npm run verify` (tsc → next lint → lint:undef → vitest → next build) |

## Migrations are DELIVERED as a file, EVERY TIME they are mentioned

A migration is useless as a code block in a chat: it has to be pasted into the
Supabase SQL editor, which means it has to be a file Wouter can open and copy.
Writing it to `supabase/migrations/` is **not** delivering it. Nor is naming it
in a sentence.

**ATTACH THE `.sql` FILE whenever the migration comes up at all.** Not only
when it is written. Also when it is amended, also when a reply says it still
needs running, also when it is one line of a longer summary, also when it was
already sent earlier in the same conversation. If the words "paste 0103" (or
any migration's number) appear in a reply, the file goes with that reply.

The reason is simple and was learned the hard way: a file sent twenty messages
ago is a file Wouter has to scroll back and hunt for, and the whole point of
sending it is that he should not have to. Re-sending costs nothing. Making him
search costs his attention, which is the scarce thing.

So the rule has no exceptions worth remembering. Mention a migration → send the
migration. And say in the caption which one it is, that it is additive and
idempotent, and which migration it follows.

## Docs are delivered as PDF, never as `.md`

The Markdown in `docs/` is the editable **source**. What gets handed over — to
Wouter, to a coach, to anyone — is **the PDF**. Nobody reads a `.md` in a
terminal, and these docs are mostly wide tables, which are unreadable raw. Write
the Markdown, then always produce and deliver the PDF alongside it:

```bash
npm run docs:pdf docs/<name>.md      # writes docs/<name>.pdf next to it
```

`pandoc`, `weasyprint` and `wkhtmltopdf` are **not installed**; the script goes
Markdown → HTML → PDF through headless Google Chrome. Two traps:

- **It must run outside Claude Code's Bash sandbox.** Seatbelt blocks Chrome's
  ProcessSingleton unix socket — "Failed to create socket directory" — and it
  aborts before rendering anything.
- **Chrome does not exit after `--print-to-pdf`.** The script waits for the file
  to stop growing and then kills it. That kill is load-bearing; without it the
  command hangs until it is timed out and backgrounded.

## Traps that have each cost a day

**The default venue offset was CEST — the SUMMER offset — all year.**
`DEFAULT_TZ = 120` in `ssa/constants.js`, labelled "Central Europe summer —
default", was what the app assumed whenever a session carried no
`tz_offset_minutes` and its log no `tzOffset`. Being a constant it asserted two
things at once: that the venue is Central Europe, and that it is summer. From
the last Sunday in October to the last Sunday in March the second is false.

Found 28 Nov 2026 on clips whose filenames stamp **12:00 and 12:15**, displayed
in the Videos tab AND the Timeline as **13:00 and 13:15**. The two tabs
agreeing is exactly what made it read as a convention rather than a fault — and
the import was right, reading the filenames at +1 (CET), so the hour appeared
between storage and display. Away from the Med it is two hours: the UK in
November is UTC+0. Same trap as `drone:coverage --tz`, whose own note already
says the venue is not always the Med.

`src/lib/defaultTzOffset.ts` replaces it with **the browser's own offset for
THAT SESSION'S DATE** — DST-correct by construction, because
`getTimezoneOffset` asked about a day in November answers for November. The
reasoning for using the device at all: whoever imports a day's footage is
almost always at the venue or in a matching zone, the laptop that cut the clips
being the best available witness to where they were cut; and when it is wrong
it is wrong LEGIBLY ("my computer is set to London") rather than silently
asserting a continent and a season. It probes **noon UTC**, so a DST change at
01:00 local cannot land on the wrong side of itself and a venue within twelve
hours of UTC stays inside the intended calendar day. A stored session offset
still wins — callers write `log.tzOffset ?? defaultTzOffsetMin(date)`, in that
order.

Two smaller things fixed with it. The offset used to be set **only inside
`if (log)`**, so a day with no log — any video-only day — kept whatever the
previously-viewed day had left in state, or the hardcoded +2 on a cold start;
it is now set on every date change. And the Upload tab's three tz selectors
(`csvTz`/`xmlTz`/`vidTz`) defaulted to +2 as well, which mis-files every clip
imported without touching them. `DEFAULT_TZ` is **deleted** rather than
corrected, so nothing can reach for a constant here again.

**Clocks are local wall-time even when something calls them UTC.** The log
exports' time column, EXIF `DateTimeOriginal`, and Drime's `captured_at` (which
is literally suffixed `Z`) are all venue-local. Read any of them as UTC and the
day is shifted by the venue offset — wrong calendar day, wrong log rows, wrong
overlay. Convert explicitly, and say which offset you used.

**A Plotly date axis prints a `Date` in the BROWSER's zone — so pass it a
STRING.** Measured against plotly 2.24.1, the version the app loads: a naive
stamp (`"2026-11-05T14:00"`) is parsed as a calendar value and printed straight
back, in any zone, while a `Date` is printed in the viewer's clock. The Weather
tab draws models that report time in TWO shapes — Open-Meteo answers in the
venue's zone with NO suffix, SSA-Race `grid.json` in UTC with a `Z` — and
`new Date(t)` therefore made the Open-Meteo curves right **by accident** (the
browser zone cancels between the parse and the print) and drew the SSA-Race
ones in the viewer's clock. On a comparison panel that put them hours apart on
one axis; on the **Boundary-layer chart, where SSA-Race is the only source**,
the whole series was in the viewer's clock with nothing on the page to
contradict it — San Juan's first frame, `16:00:00Z`, is 08:00 on the water and
read 16:00. Use `wallStamp(t, tz)` from `venueTz.js` for any chart x value and
`racingWindowIn(tz)` for the opening zoom; `localRacingWindow()` is DELETED
because it built the window from `new Date().setHours(10)` — the viewer's hours
on the viewer's date, which late in a European evening is already tomorrow at a
venue still sailing its afternoon. The deck was never affected: it converts
every model onto one venue-local grid first, which is also the fix.

**ψ was inflated on CLOSE shots, and the test suite could not see it.**
`solvePsi` reads ψ off the image displacement between two centreplane landmarks
and used to convert that displacement with ONE scale — the mast's. The two
landmarks are at different depths and therefore at different scales: a transom
7.8 m abaft the mast images LARGER, so its share of the displacement is worth
fewer millimetres per pixel. The inflation is exactly the product of the two
ends' depth factors, `R²/((R+d_f)(R+d_a))` — **1.45 at a 25 m range, 1.31 at
33 m, 1.013 at 260 m**. Every ψ test in `sailTrim.test.ts` used `RIG`, which
shoots from **260 m**, where the error is 1.3 % and invisible; Baraka's frames
are at 25–34 m. Because the factor depends on the RANGE, two frames of the same
trim shot from different distances got ψ wrong by different amounts — which is
how a port-tack measurement comes to disagree with a starboard-tack one with the
trim identical on both. Fixed by dividing by `effectiveSeparationMm` instead,
which needs each landmark's own depth (`baselineLandmarkDepths` in
`rigModel.ts`) and falls back to the old answer when they are not supplied.
**Frames measured before this carry the old ψ** and must be re-saved to pick up
the correction. `SAILTRIM_VERSION` is bumped for exactly this reason: it is
stamped on every annotation, and `staleFrames` compares it, so the Photos tab's
redo panel offers the affected frames by itself. It used to look only for a
moved DATUM, so a maths change left it reporting that everything was current.

**The forecast deck had no definition of "today", so it built one from
whichever model's data started earliest — and that is yesterday.** Two readers
each took day 0 for themselves: `buildDaily` from `lt[0]` (the primary model)
and `captureComparison` from `keys[0]` (the union grid). The deck mixes two
families whose series do NOT begin at the same place. SSA-Race is published UTC
and converted to venue-local, so its grid starts at its cycle — on the 6 Nov
San Juan deck, `2026-11-05T16:00Z` = **08:00 PST on the 5th**. Open-Meteo is
asked with `timezone=<venue>` and anchors `forecast_days` on the **UTC** date,
so every one of its models began `2026-11-06T00:00`. Zero overlap. The grid
therefore started on the 5th, both readers called the 5th "today", and:
the comparison charts were ranged `[Nov 5 08:00, Nov 5 20:00]`, where only
SSA-Race has data — **six models in the legend, one line drawn**, and no ±1σ
band, because a band needs two models at the same hour; "Details for today" was
yesterday, off one model, with `weightedBand`'s 1 kn floor manufacturing a
±1 kn range that reads as agreement; and the confidence slide compared SSA-Race
on the 5th (5.3 kn) with HRRR on the 6th (22.7 kn) and called the difference
7.6 kn of model spread. It was not spread, it was a day. The Outlook slide
reads Open-Meteo and was right, which is how one deck came to say **4-10 kn for
today and 22-31 kn for Friday — the same day**. `deckDay()` now picks the day
the MOST models cover among those not yet past at the venue, and the table,
the charts, the hpbl slide, the wind weight, the title and the filename all
take it. Note this is NOT the Plotly-`Date` bug above: the deck's axis values
were fine, it was the WINDOW that was on the wrong day.

**The crew-kit tier keyed on wind alone.** 6 kn at 10-12 °C with rain came out
"Light · Shorts · Technical tee", photographs included, with the temperature
reduced to a caption underneath. Wind chill is a correction to how cold you
feel; the air temperature is what you sit in for five hours. `tempFloorTier`
and `skyFloorTier` now set a floor the wind can raise but not lower (<18 °C
medium, <14 fresh, <9 heavy; rain fresh, showers medium), and the slide says
which input dressed it up. Being over-dressed costs a layer in the bag.

**A date and a log are two arguments, and nothing used to tie them together.**
`uploadSessionStats(date, rows, xml)` filed whatever log was in memory under
whatever date was on screen. Both callers hold the two apart for a moment:
`loadDate()` sets the new `activeDate` and only THEN awaits the new day's log out
of IndexedDB, and `handleImported()` sets the imported day's log and only then
awaits a `getUser()` before switching the date. `useStoredStats`'s upload effect
keeps `rows` out of its deps (a new array identity every render would re-run it
constantly), so it fires inside those windows with the last day's log — and that
is how three `session_phase_stats` rows came to hold a neighbouring day's phases.
`phasesNotOfDay()` now refuses the contradiction in the client AND in the route
(409, so an old bundle cannot do it either), and the effect depends on
`rows[0].utc` so the refused upload is retried once the right log lands. ANY phase
starting on the date passes, which keeps a session through local midnight legal.

**A newer iPhone's HEIC defeated BOTH of the libraries that read a photo, and
each failure was reported as something else.** Two iPhone 16 Pro frames would
not import: *"IMG_2559.HEIC: thumb load failed"*. Nothing was wrong with the
thumbnail.

- **heic2any could not decode them at all** — `ERR_LIBHEIF format not
  supported`, thrown in **18 ms**, i.e. before it touched a pixel. 0.0.4 is from
  2021 and is the last release. Replaced with **libheif-js 1.19.8**
  (`cdn.jsdelivr.net/npm/libheif-js@1.19.8/libheif-wasm/libheif-bundle.js`),
  which does all of them and is *faster* on the ones heic2any could do (830 ms
  against 1854 ms on a 12 MP iPhone 12 frame; ~2-4 s for a 24 MP one), for the
  same bundle size. One call site, `heicToJpeg` in `cdnScript.ts`.
- **exifr cannot read their EXIF either**, and this is the worse half.
  `canHandle` does `if (file.getUint16(2) > 50) return false` — the size of the
  **`ftyp` box** — before it looks at a single brand. An iPhone 12 declares six
  compatible brands in **40** bytes and passes; an iPhone 16 Pro declares nine —
  Apple added `MiHA`, `heix` and `tmap` for the HDR gain map — in **52**, and
  gets *"Unknown file format"*. 7.1.3 is the last release, so there is nothing to
  upgrade to. `heifExif.ts` lifts the EXIF out of the container by hand
  (`meta` → `iinf` for the `Exif` item, `iloc` for where it is) and hands exifr
  the bare TIFF block, which it parses perfectly well — the sniff was the only
  problem. `parseExif` in `cdnScript.ts` is the entry point and **every** caller
  goes through it. Checked against `exiftool`: identical time, model, lens,
  24 mm equivalent, orientation and position, and on a file exifr DOES accept
  the two routes agree field for field.

Why the EXIF half matters more: every caller falls back to **now** when the
parse fails. `readExif` returns `utc: null`, `dateOf(null)` is today, and the
photo is **filed under the day it was imported** — silently, and
indistinguishably from a photo that really was shot today, which is how it hid.
It also arrives with no focal length, which makes SailTrim **skip** the depth
correction and ψ's effective separation rather than approximate them.

And the reason it surfaced as a thumbnail error: `importFiles` had
`try { jpeg = await convertToJpeg(file) } catch { jpeg = file }`, so the
undecodable original was stored, the import logged a **tick**, and the failure
came out of `uploadThumb` → `generateThumbnail` → `new Image()` minutes later,
naming the wrong step. That catch is gone. A photo that cannot be decoded now
fails at import, by name, with the reason — which also means IndexedDB can no
longer hold HEIC bytes that `uploadPhotoToCloud` would PUT as `image/jpeg`.

**The shared debrief glossary is ONE SQUAD'S vocabulary, and it was being sent
to every boat.** Ryujin's 7 Nov debrief came back naming a sail she does not own
— *"MH0 (referred to as 'the zero')"* and *"J-Zero (jib top / masthead zero)"* —
when the sail discussed all day was her **J0**. Her wardrobe **was** loaded and
J0 **was** in the prompt. What beat it was `DEFAULT_GLOSSARY`: `MH0`, `BRO` and
`mo` in `sails`, plus a mishearing map pointing `mode zero`, `mower`,
`emmage zero`, `the mode` → **MH0** and `Brault`, `raw` → **BRO**. Exactly the
same mistake as `northstarConditions()` falling back to Northstar's sailmaker
sheet for any boat: one boat's reference leaking into another's and asserted as
fact.

`foreignCodes()` in `debriefGlossary.ts` now drops a shared sail code the boat
cannot be shown to have, and `withOverride` drops the alias/fixup pairs that
point at one. **The two failure directions are not equal, which is what settles
the design**: a MISSING correction leaves a garbled word a reader spots, a WRONG
one invents a sail the boat has never owned and reads as a finding.

Three things it has to get right, each learned from the real wardrobes:
- **generics are not codes.** `mainsail`, `main`, `jib`, `genoa`, `spinnaker`,
  `kite`, `staysail`, `jib top`, `A-sail` appear in **no** boat's wardrobe, so
  filtering on the wardrobe alone would strip the ordinary word for a mainsail.
  `GENERIC_SAILS` names them.
- **a nickname is in no wardrobe either.** Northstar's crew say "mo" for her
  MH0; a wardrobe lists sails, not slang. A code survives if it is a route to a
  code the boat has.
- **and the wardrobe may spell it the other way.** Northstar's own sail list has
  both `MH0 A` and `MHO B` — zero and letter O — so the alias is followed in
  BOTH directions or a boat that only ever spelled it `MHO` loses the canonical
  form.

Measured on the real transcript, with `--boat Ryujin` (which
`debrief-resummarise.ts` now accepts, because without a glossary the script was
reproducing a DIFFERENT prompt from the app's and so could not see this at all):
MH0 1→**0**, masthead zero 1→**0**, jib top 2→**0**, J0 6→**11**.

Impact on the other boats, checked rather than assumed: **Northstar loses
nothing** (she owns MH0 and BRO, and keeps `mo` through the alias); Baraka loses
`BRO` and its two fixups, which she has never owned; Warp loses MH0/BRO/mo. A
boat with **no** wardrobe — a rival, a bench run, every existing test — is
untouched, and `withOverride(undefined)` still returns the same object.

**Two terms the model was wrong about, and one it was RIGHT about.** `wind
weight` is a real term (the strength or pressure of the breeze — Wouter, 8 Nov);
it is now an alias, and the `['the weight', 'the AWA …']` fixup is explicitly
scoped away from it, because that fixup was aimed straight at it. `cals` is the
instrument wind calibrations. **But "more depth in the middle" was faithful** —
the transcript says *"butt forward a little bit and put some more depth in the
middle"*, so the hand correction to "bottom-section" is domain knowledge
overriding the room, and encoding it would teach the summariser to contradict
its own transcript. A boat fact like that belongs in Boat → Debrief words, not
in `fixups`.

**An angle is a whole number of degrees** (`QUANTITIES`). The recogniser writes
"one thirty" as `1.30`, so `1.30–1.35 TWA` is **130–135** and `1.15–1.20` is
**115–120**. This is the OPPOSITE of the lost-decimal rule above it and the two
must not be confused: a SPEED of 130 is a lost point (13.0 kn), an ANGLE of 1.30
is an added one.

**"The debrief transcription is cut short" has been FIVE different things.**
Asked again on 8 Nov 2026, and the honest answer each time was somewhere else:

| round | it was | fix |
|---|---|---|
| 1 | the BOX — `rows={5}` scrolling, content stopping at a bottom edge | `bd975f6`, `c0cc5b1` → `AutoTextarea` |
| 2 | the MODEL running out of room, unflagged | `a0f2698`, `4a89f15` |
| 3 | raising `max_tokens` would have 504'd — the ceiling is a TIME budget | `01a5516`, `3a2ed63`, `4fa4600` → `summariseWithContinuation`, 3 rounds |
| 4 | the box again, in the ONE box round 1 missed | below |
| 5 | **the real one**: a reply that stops mid-sentence and reports itself COMPLETE | below |

**Round 5 is the one that was actually happening**, and it is worth knowing how
it was pinned down, because rounds 1 and 4 were me guessing at a screen again.
Ryujin's 7 Nov debrief stored **1,151 characters** ending
`"…allowed for a quick "`. The input was still in `~/Downloads`
(`Record-42.wav`, 48 kHz mono, **17:52**), so the whole pipeline could be
re-run on the laptop rather than reasoned about:

- `ffmpeg -ac 1 -ar 16000 -b:a 48k -f segment -segment_time 300` reproduces the
  browser's chunking exactly → 4 chunks, 1.8 MB each;
- each posted to Scaleway whisper → **13,870 chars, no empty part**. The
  transcription was never the problem;
- `collapseRepeats` removed **0** chars — no whisper loop either;
- `debrief-resummarise.ts` on that transcript → **`finish_reason: "stop"`, JSON
  valid and closed, 0 continuations, "complete"** — and the text stopped in the
  SAME sentence. Reproducible, so not a one-off.

So Mistral returns a **properly closed JSON object around an unfinished
sentence** and calls it a clean stop. `stoppedCleanly` said finished;
`repaired` said finished; the continuation loop — which works — never ran; no
warning was shown; 1,151 characters were saved as a whole note. Nothing in the
metadata or the shape of the payload can see this. **Only the content can**:
`endsMidSentence()` is now the THIRD signal (`src/lib/debriefJson.ts`), and it
is the same function `debrief-stored.ts` has used to diagnose this by hand since
it was written — imported, not copied. With it: one continuation round, +2,365
chars, **5,657 chars and nine sub-headers instead of 1,151 and five.**

It errs toward flagging on purpose (a warning on a finished note costs a
second's reading; a missing warning saves a note with its last point gone), and
the cost is bounded — the loop already stops as soon as a round adds nothing, so
a false positive is ONE extra call. It is applied only to MODEL output: **20 of
38 stored debrief fields end without terminal punctuation, but most of those are
HAND-TYPED** notes ending on a bare header or `#actions`, which is normal.
`max_tokens` is irrelevant here — 1,151 chars is nowhere near 8,000 tokens; the
model just stopped. And it is OFF for `note` mode (`contentSignal: false`): one
dictated line, tidied, legitimately ends without a full stop, so the signal
would fire on an ordinary note and charge a round trip to somebody holding a
phone on the dock — to guard a 40-second recording against an 8,000-token
ceiling it cannot reach. The other two signals stay on in every mode.

Round 1 gave every NOTE box `maxHeight="none"` and left the **transcript** box at
the 60vh default — the one box that holds forty minutes of speech, in 11px
monospace grey on navy where the scrollbar is nearly invisible. The cap was there
so a long transcript could not push the Save button off the page, and in both
panels that box is the LAST element, BELOW the buttons, so it never could.

And round 4 found the quiet one underneath: `transcribeChunks` joined an **empty
chunk** in without a word. A recording whose last 5-minute part transcribed to
`''` produced a transcript that stopped at the part boundary before it, and the
summariser faithfully summarised the stretch it was given. It now returns
`{ text, parts, silent }` and `describeSilentParts()` names which part and where
it sits in the recording, clamped to the real duration. An empty part can be
legitimate (nobody talking, or a 10-second final part), so it reports rather than
raises.

The general lesson, and the reason this keeps recurring: **"looks cut short" is
not a measurement.** `scripts/debrief-stored.ts` exists because the last 200
characters settle it in one go. The panel now states the transcript's own size —
characters, parts, minutes of audio — so a short note can be attributed without a
script: full transcript + short note is the model (`debrief-resummarise.ts`,
which needs the transcript, hence the **Copy transcript** button, since the
transcript is discarded the moment the draft is saved).

**The consent gate counted the room by ROLE and never counted the person
pressing the button.** `team_recording_consent()` (0078) counts only
coach/tl1/tl3 — rightly, so an owner who never opens their profile cannot stop a
coach debriefing. But `POST /api/admin/teams` auto-grants the CREATOR a
`team_manager` membership, so **a team you make and are the only member of comes
out `total = 0`**, and the route reads `total > 0 AND consented = total` as its
answer. A team of one consenting person was told its team had not consented, by a
panel that could name nobody — and the profile box it sent him to was already
ticked. Three dead ends in one message. The general error is bigger than the
one-person case: a `team_manager` or consultant who runs the debrief themselves
was gated on everyone else's consent and never on their own, while their voice is
on the recording. 0105 counts the caller alongside the sailing roles — pressing
the button IS being in the room — and returns `you_consented` separately so the
recorder can offer the tick box **on the spot** rather than sending the only
member of a team to look for it. One real consequence to expect: a non-sailing
member who had never ticked can now be refused where they were not before
(peter.greenhalgh@doylesails.com on Baraka GP, 8 Nov 2026), which is the point.
Two smaller things it clears up: consent **has always been retroactive** —
nothing anywhere compares `recording_consent_at` to a recording's date, so
ticking it today lets last month's debrief be summarised, which neither the page
nor the panel used to say — and the profile page has **no save button** because
it writes on change, which reads as broken when the only confirmation is a grey
"· Saved." in small print.

**A PDF's JPEGs are not always in the file as JPEGs.** `pdfImageExtract`
scans the raw bytes for `FF D8 FF … FF D9`, which works because North writes
`/Filter /DCTDecode` and the JPEG sits verbatim. Baraka's Sail Vision reports
write **`/Filter [ /ASCII85Decode /DCTDecode ]`** — the same JPEGs, ASCII85
armoured, so there is **no SOI marker anywhere in the file** and the scan
returned zero. `importScan` swallows an extraction failure on purpose, so twenty
scans imported with no photos and nothing said why. `extractJpegBytesList` now
falls back to `extractAscii85JpegList`, which pairs `/ASCII85Decode` with a
`/DCTDecode` in the same dictionary and checks the decoded bytes really start
`FF D8 FF`. The images come out in document = PAGE order, which is what maps
photo *i* onto scan *i* — and the report burns the source filename into each
picture, so that mapping is checkable by eye.

**Open-Meteo picks a LAND grid cell unless you tell it not to.** `cell_selection`
defaults to `land` — "prefer a cell on land with similar elevation" — and for a
marine point that is the wrong cell, sometimes by miles. Asked for Svenner fyr
(whose own DEM elevation is 12 m, it being a lighthouse islet) ICON-EU returned a
cell **5.7 nm inland** and ECMWF one 4.9 nm inland, and an inland cell's 10 m wind
carries a land roughness no anemometer at sea ever sees. Measured side by side:
icon_eu **16.99 km/h on the land cell against 23.27 on the sea cell**, a 37 %
difference — larger than any bias a MOS fit has ever found here. The 1 km
metno_nordic barely notices (32.60 against 32.17) because it has a sea cell at
the station anyway, which is why this hid for so long. The ELEVATION Open-Meteo
echoes back is the REQUESTED point's, not the cell's, so it reads the same for
every model and tells you nothing; the cell's **distance from the point** is the
only signal, and `mos-fit.ts` prints it every run.

What it cost: every MOS number measured before 27 Oct 2026 was against a land
cell. Gullholmen's headline gain was 16.2 % and is really **10.8 %**; ECMWF's
27.5 % at Svenner is really 3.1 %, because almost all of its "error" was the
inland cell. Worse, the APP had it too, so the forecast on screen was the wrong
place: measured against Northstar 76's own logged 30 m wind over nine days at
Porto Cervo, ECMWF read **5.17 kn low raw and 3.87 kn low even with the venue's
stored correction on top** — and 0.25 kn low on the sea cell with no correction
at all. `cell_selection=sea` is now set in `openMeteo.js` (one constant,
`CELL_SELECTION`, used by all three URL builders), in `tracker-import.ts`, and
in both fitting scripts, and `cellSelection.test.ts` asserts it for every model
in `MODELS`, because a missing query parameter has no symptom.

**A MOS spec belongs to the cell it was fitted against**, so fixing the app
without touching the specs would have been worse than leaving it alone:
`a·x + b` fed a different input is an offset of `a·(x_old − x_new)` applied to a
forecast nobody looked at. And the shipped Med specs had never matched the app
anyway — the **wind-verification** project's fetch asked for
`cell_selection=nearest` while the app asked for nothing and got `land`, so the
mismatch predates the fix. `mos-med-refit.ts` (runbook above) refits all three
venues against `sea`, on the original three years of logfile truth.

What survived: **Sorrento** icon_eu sector 27.5 % and ECMWF diurnal 27.6 % (both
within a point of the figures the original pipeline got, which is the best
available check that the TypeScript reimplementation matches `mos.py`);
**Porto Cervo** ECMWF sector 20.5 %, ARPEGE sector 17.9 %, icon_eu 9.5 %;
**St Tropez** icon_eu 18 %. What did not: AROME at Porto Cervo (1.1 %, and worse
in the held-out 2024 regatta), ARPEGE at Sorrento, and three of St Tropez's
four. **St Tropez's failures are a REGIME split, not noise** — every model's raw
rmse there is 3.0-3.6 kn in the June sea-breeze regatta against 1.9-2.9 in the
October gradient ones. The two regimes are now fitted apart (`--venue st_tropez`
runs it automatically; the split is declared on the venue in the script), and
the answer is mostly negative and worth not re-deriving:

- **June earned nothing.** With one sea-breeze regatta the only available
  blocking is by DAY, and a correction fitted on six days of that week is worse
  on the seventh for every model (AROME 1.48 -> 2.50 kn on 9 June, 3.59 -> 4.26
  on the 10th). The June error is not a stable bias, it is day-to-day. Two of
  the four models' June-only fits did beat the pooled fit — by 0.05 kn — and
  still failed the held-out-day bar.
- **October earned one.** AROME, fitted on the gradient pair alone and held out
  one regatta at a time, gains **5.1 % and holds in both** where the pooled fit
  gained nothing. So AROME is corrected outside May-July and raw inside it.
- **The window is where "raw" gets SAID.** `applyMOS` falls back to
  `spec.models` for any model the window does not name, so a model is left out
  of `seasonal` only when its default came from the POOLED fit, which had to
  hold in every regatta including June — icon_eu improves the June regatta
  3.56 -> 3.09, so it keeps correcting there. AROME's default came from the
  October arm and was never asked to work in June, so the window names it
  explicitly as raw. Getting that fallback backwards would apply October's
  coefficients to a sea breeze.

A second June regatta is the one thing that would make the sea-breeze arm
testable; everything else at that venue is now measured.

**An rmse-optimal MOS slope is a SHRINKAGE, and rmse cannot see what it costs.**
OLS sets `a = cov(x,y)/var(x)`, so a model poorly correlated with the truth gets
pulled toward the climatological mean — and rmse is MINIMISED by exactly that.
It reads as a large gain and it pays for it with the venue's strong wind. Found
at Long Beach (`dc65a29`): ECMWF's corrected forecast warned on **0 of the 130
hours** Angels Gate really had >= 18 kn, where raw warned on 86, and the 24 kn+
bin error went from roughly unbiased to -12.6 kn. None of rmse, the per-block
stationarity bar or the parameter ceiling can detect it, because all three
average over a distribution whose mass is in the middle.

**The slope alone is not the diagnostic.** `a < 1` rotates the forecast about
its fixed point `x* = b/(1 - a)`, so the sign of the change at a strong-wind
threshold T is the sign of `T - x*`. Sorrento's icon_eu has a = 0.76 and
x* = 20.4 kn — above almost everything that venue blows — so it LIFTS the whole
observed range; Porto Cervo's ecmwf has a = 0.70 and x* = 9.2 kn, so at 20 kn it
takes 3.2 kn off. The same slope to one decimal place, opposite behaviour where
it matters. Report `shrinkageAt`, never `a`.

What the Mediterranean audit found, 28 Oct 2026. Of the eight shipped
corrections, **three go to raw**: Porto Cervo's ecmwf kept 27 % of raw's
>= 20 kn hits (10 of 37) and turned a +0.8 kn top-bin error into -4.0, on three
regattas — and a pure offset there is WORSE than raw (4.34 against 4.02), so the
whole 20.5 % was shrinkage and nothing else. Sorrento's two surviving slopes are
the **abstention** case and worth not mistaking for a pass: no model there ever
forecast 16 kn at all (0 of 35), so there is no warning rate to protect, and the
top-bin error is unchanged from raw. The bars and the measurement live in
`src/lib/mosFit` so every venue's refit gets them, with the result pinned in
`src/lib/__tests__/mosTail.test.ts`.

**An upsert that hands ONE row object to both `insert` and `update` deletes
whatever the caller did not know to send.** Every field written `x ?? null`,
which is right for an insert and destructive for an update. Swept every route
that calls `.update()` on 26 Nov 2026: exactly **three** had the shape, and all
three were losing real data.

| route | what it erased |
|---|---|
| `boats/[boatId]/videos` | `bunny_storage_path` — the ONLY playback source a pre-proxy row has. A rename or a tag edit could un-play a clip, because `toLegacyVideoShape` never exposed the field, so every caller sent `null` |
| `boats/[boatId]/photos` | **`analysis_data`**, which holds `sailTrim` — hand-marked geometry, the most expensive data in the app and the only part nothing regenerates |
| `boats/[boatId]/backfill-from-bunny` | the same `analysis_data`, plus video **tags** — with the service key, over a whole boat's history, from one admin button |

The photos case is the one to understand, because every client writer was
already *trying* to merge — `{ ...photo.analysis, sailTrim }` — but each merged
into **its own idea of what is stored**. `savePhotoSailTrim` (the timeline)
writes the shared row and nothing local; `photoStore.mirror()`, fired when a
deferred original finally uploads on Wi-Fi, sends the IMPORTING DEVICE's
`analysis`, which never heard of that measurement. Import on cellular, measure
from the timeline, come back to Wi-Fi — geometry gone, no error, no trace.
PhotosTab escaped only because `mergeCloudIntoLocal` folds the cloud's copy in
first, and that function has **one caller**. `savePhotoSailTrim`'s own header
names the trap and works around it by sending the whole row back; a trap every
caller must remember is one a caller eventually forgets.

**Merge server-side, and know which side is newer.** The live photos route
merges the INCOMING write over the stored row (the client is making the
change). `backfill-from-bunny` merges the other way — stored wins per key —
because its source is a `photos.json` snapshot that can only be OLDER than the
row. Getting that backwards is silent. **`campaign/conditions` is the pattern
done right** and is the one to copy: read the stored blob, spread it, and patch
only the keys the body actually names (`if ('details' in body)`).

**BUNNY IS THE ARCHIVE. Nothing is kept on the SSD cards** (Wouter, 27 Nov
2026: "Bunny is a delivery player, then archive. No files are kept on the SSD
drives"). So the cards are a transfer medium, and once a day is up and the card
is reused Bunny holds **the only copy there is**. Every storage decision turns
on this, in the direction that is easy to get wrong: "no database row points at
it" means the app cannot REACH the footage, NOT that a copy exists somewhere
else.

`scripts/stream-dedupe.ts --unreferenced` found **163 videos holding 81.7 GB**
that no row points at, and offers to delete all of them. Do not.
`scripts/stream-unreferenced-triage.ts` (read-only, no `--write` at all) is what
to read first. It groups by the footage day the camera's own FILENAME gives —
not Stream's `dateUploaded`, which is seven months later on the 2025 material —
and then asks the only question strong enough to delete on: **does a playable
row exist for THIS clip, by title?**

- **41 videos / 19.9 GB are September 2025**, uploaded April 2026, and
  hand-named: `DJI_20250903151003_0067_WWL_hoist`, `_0003_Race3_start`,
  `_0009_Monaci`, `race2_NS_gybe`. Somebody labelled those by hand, the app
  holds **nothing** for those four days, and with no card copy they are the only
  copy of last year's regatta. That is a RECOVERY job — give them rows — not a
  cleanup one.
- **"The day has clips" is far too weak**, and was nearly acted on. A
  whole-card original is continuous footage and the cuts are selections out of
  it, so deleting the original destroys whatever was never cut, with no way to
  tell afterwards what went. 2026-05-19 has 16 unreferenced files against 10
  playable rows.
- **The per-file test is `src/lib/clipTitle.ts`**, with the real titles pinned
  in its test, because a false match calls unique footage superseded and
  superseded is what gets deleted. Separators are interchangeable
  (`20260911135629_race-start_day9_drone.mp4` is the row's
  `20260911135629 race-start day9 drone`) and a trailing `720p` marks a
  rendition of the same clip — but `isUsableTitle` refuses a title that names a
  category rather than a clip. **`undefined` is a real title in the library**,
  on 3.5 GB of 1080p, so matching it against a row of the same name would have
  deleted unidentified footage on the strength of a bug in a title field.
- `--emit twinned|untwinned|A|B|C|derived|originals` prints bare guids, and
  `stream-dedupe.ts --from-list <file>` deletes exactly those — **re-checking
  every guid against the database at delete time** rather than trusting the
  file, since a row can be written in between and a list is a thing that gets
  hand-edited. A listed guid that is referenced is refused by name.

**A clips:day RE-RUN for a day already uploaded inserts a whole second set of
rows.** The upsert dedupes on `bunny_stream_id`, then on `external_id` — and
`external_id` is the importing DEVICE's IndexedDB key, minted fresh every
import, so nothing matches. Live on 27 Nov: 453 rows, **11 redundant across 7
clips** (four pairs on 29 Sept from a re-cut, seven rows for two clips on 12
July from repeated imports). `npx vite-node scripts/video-row-dedupe.ts` lists
them; it is read-only and has no `--write`, because **the tags go the other
way**: three of the four 29 Sept pairs have the live copies on one row and every
tag on the other (`proxy✓ orig✓ / tags 0` beside `legacy✓ / tags 10`), so "keep
the playable one, delete the rest" throws away ten tags a person typed. It
prints the tag merge first. Its grouping key includes the TITLE, which is
load-bearing: on 10 Sept two rows share a start time to the second and are
different clips — `…day8 drone` (146 MB) and `…day8 Camera` (36 MB), two
cameras on one moment.

**The decision is `plan()` in `src/lib/videoRowDedupe.ts`, not the script**, and
it has been wrong three times — every time because it counted non-null locator
COLUMNS and called the number "renditions", and every time only real rows showed
it. The seven live groups are pinned in its test:

- **A column is not a copy.** Both `IMG 2894` rows read "1 rendition", both rest
  on a legacy `bunny_stream_id` alone, and one of those guids points at a Stream
  video Bunny has **deleted**. The count made the pair symmetrical, so a
  tie-break decided it — and a tie-break cannot know which guid resolves, so it
  could keep the dead row and delete the only one that plays. Every guid is now
  resolved against the library listing and marked ✓ / ✕. A guid that exists but
  holds **zero bytes** is ✕ too: an abandoned TUS upload leaves 192 such stubs.
- **A different LENGTH is a different cut.** `20260929153553` is 95.5 MB / 100 s
  on one row and 85.8 MB / **90 s** on the other. The other three 29 Sept pairs
  really are one encode twice (bytes within 0.03 %); this is one moment cut with
  two windows, so dropping the longer row loses ten seconds of footage. Over
  `LENGTH_TOL` (2 %, encoder jitter) the group is held back and not planned.
- **"Nothing plays" is not a dedupe question.** All four `11591` rows have no
  copy anywhere. There is nothing to dedupe — the question is whether to keep
  one row as the record of a clip that is not in the cloud. The old rule ranked
  them anyway and picked the ONE row of the four with **no tags** over three
  carrying seven each, because `created_at` was the only tie-break left.
- **Count copies, don't test for one.** On the 29 Sept pairs both rows play, so
  a yes/no liveness test ties and falls through to the tags — keeping the
  legacy-only row and giving those clips worse playback than they have now, to
  save an UPDATE that takes a second. **Tags carry forward; an HD ladder does
  not.** So: most live copies, then unverified ones, then tags, then oldest.

Held-back groups are kept OUT of the printed SQL, because the SQL is the thing
that gets pasted. Storage paths are shape-checked, not probed, and shown `?`.

**A target shape must be scoped to the boat it belongs to.**
`northstarConditions()` fell back to Northstar 76's sailmaker sheet for ANY sail
with no override, so Baraka's mainsail scans were drawn against another boat's
reference trim — under a panel and a chart legend both reading "Northstar
target". It now needs the boat name and returns nothing for a boat it is not
sure about: **absent means no target, never Northstar's.** A wrong target is
worse than none, because a target is the thing you trim against.

**`tsc` does not check a single `.jsx` file here** — `allowJs` without
`checkJs`. A clean typecheck says nothing about the components. What bites for
those: `npm run lint:undef` (scope-aware `no-undef`) and `next build` (module
resolution).

**`next build` while `next dev` is running corrupts the dev server.** Both write
`.next/`; every page then 500s with `Cannot find module './NNNN.js'`, including
pages you never touched. Stop the server, `rm -rf .next`, restart. To build
without stopping dev, build in a copy that gets its own `.next` — always the
**same** directory, wiped first:

```bash
B="$TMPDIR/ssa-build"; rm -rf "$B" && mkdir -p "$B"
rsync -a --exclude .next --exclude .git --exclude node_modules ./ "$B"/
ln -s "$PWD/node_modules" "$B/node_modules" && (cd "$B" && npx next build)
```

Never a fresh name per task (`ssa-motion`, `ssa-badge`, …): each copy is
~750 MB with its build, nothing reaps `$TMPDIR` on macOS, and ten of them
filled the disk in September 2026. If you find stray `$TMPDIR/ssa-*` dirs,
they hold no `.git` and are safe to delete.

**Stop every dev server you start before you finish.** A backgrounded
`next dev` outlives its session: kill the `npm`/`next dev` parent and the
`next-server` child survives, orphaned. 26 of them were found running from
deleted copies — holding the deleted `.next` caches open (so `rm` freed
nothing) and pushing GBs into swap. From the directory you started it in,
kill every Next process running there — and only there, so Wouter's own dev
server in another checkout survives:

```bash
for p in $(pgrep -f "next dev|next-server"); do
  [ "$(lsof -a -p $p -d cwd -Fn | sed -n 's/^n//p')" = "$(pwd -P)" ] && kill $p
done
```

**Nothing but `next build` sees the ROUTE TREE, so it has its own test.** A
commit added `api/videos/[id]/share` beside the existing `[videoId]/share`;
tsc, vitest, `next lint` and `lint:undef` were all green and Vercel died in
1.1 s with *"You cannot use different slug names for the same dynamic path"*.
It is a property of the directory layout, not of any file, so no file-based
check can catch it. `src/lib/__tests__/appRoutes.test.ts` now asserts one slug
name per level and one `route.ts` per resolved URL. Two dirs differing only in
slug name resolve to the SAME URL — so even where Next tolerates it, one of
them is silently unreachable.

**`localStore.js` owns the `ssa-db` schema and is the only file allowed to name
a version.** Everything else opens `indexedDB.open('ssa-db')` versionless. A
hardcoded version elsewhere dies the moment `DB_VER` is bumped — that is how
photo import, SailScan and SquashShots were all silently dead for a day
(fixed in `b12a7c6`).

**And `DB_VER` must not MOVE for anything that is not a day's data.** The rule
above is not the whole rule, and reading it as "just don't name a version
elsewhere" cost an evening: `DB_VER` went 5 → 6 to add a `prefs` store, nothing
named a version anywhere, and after a reload no video played at all. Those
versionless opens — SailScanTab, PhotosTab, AdminTab, photoStore, the admin
backfill panel — never listen for `versionchange`, so none of them CLOSES when
an upgrade is needed. IndexedDB then blocks the upgrade until every other
connection goes away, and `openDb()` never resolves: no error, no rejection, a
promise that hangs, and every read behind it waiting for ever. The failure is
not the new feature not working; it is everything else silently stopping.

So a bump is only ever for the day's own stores, and only worth its risk for
them. Anything else — a remembered folder, a UI preference — gets its OWN
database (`ssa-prefs`, `src/lib/prefsStore.js`): separate version, separate
upgrade, nothing else connected to block it, and it closes itself on
`versionchange` rather than becoming the same trap one level down.

**A photo's instrument data only reaches the cloud at import.** Enrichment reads
the day's log from IndexedDB, which only exists on the machine that imported
that day's CSV. `PhotosTab` re-derives the overlay on screen for the viewer, so
a broken photo looks fine to whoever imported it and blank to everyone else.
Use `media:upload`, which reads the log from the cloud instead.

**Re-importing a day's CSV through the Upload tab rewrites its cloud log.** That
is the `reduce` path: on 09-08 it halved 6,895 rows to 3,448 and dropped
`pBurn`/`sBurn`. Never do it to get photo tags — the script exists for that.

## Layout

`SmartSailingAnalytics_UI.jsx` is a 20-line compatibility barrel, not the app.
The shell is `components/SSAApp.jsx`, composing hooks in `components/ssa/`
(`useCloudSync`, `useBatchActions`, `useClipPlayback`, `useClipMetadata`,
`useWorkspaceIdentity`). Components live in `components/{video,sync,charts,mobile}/`
and pure logic in `lib/`. Import from a component's own file, not the barrel.

**The app is at `/`, behind the login** — `src/app/page.tsx` is
`user ? <AppHome /> : <Home />`, so signed out you get the marketing page and
signed in you get the tabs (`ssa/LazyTabs.jsx` loads each one). So the Weather
tab is `/` → Weather, not a route of its own, and there is no dev route that
mounts it: verifying a weather change means signing in.

**`/admin/weather` is NOT the Weather tab.** It is an admin-gated iframe of
`weather.wvsailing.co.uk`, a self-contained app in its own repo, so it looks
nothing like SSA and nothing in `src/components/weather/` affects it. Matching
on the filename sent two sessions to the wrong page.

**Flow A decides PER CLIP whether to transcode, from the measured link.** It
used to always encode a 720p proxy in the browser first. That pays when BYTES
are the bottleneck — a 2 GB card file over dock wifi becomes 60 MB, which is the
difference between arriving and not — and is pure cost when they are not: on 27
Nov 2026 a 35 s clip's "proxy" came out **the same size as its original**, after
minutes of CPU, and was a worse copy than Bunny would have made from the
full-quality source.

`src/lib/uploadStrategy.ts` does the arithmetic, `uploadStats.ts` remembers the
inputs. With S = source bytes, P = predicted proxy bytes, U = uplink B/s and
E = encode throughput in bytes of SOURCE per second, sending as-is is faster
exactly when **U > E·(1 − P/S)**. P is predicted from the duration and the
encoder's own target bitrate, so the decision can be made BEFORE spending the
CPU. A 1.25× margin biases toward transcoding, because being wrong about the
uplink costs a long upload on a bad link while being wrong about the encoder
costs some CPU on a good one.

- **With no measurements it transcodes** — the old behaviour exactly. A first
  upload on an unknown link is the worst moment to gamble.
- **With a HARDWARE encoder it will nearly always still transcode, and that is
  correct.** The crossover is `U > E·(1.25 − P/S)`, so on a 200 MB 2-minute
  1080p clip it takes **60 Mbit/s of uplink at 8 MB/s of source and 136 at
  18 MB/s** before sending as-is wins — faster than most fibre upstream. A
  nearly-free encode that cuts the bytes by two thirds is simply worth doing.
  Sending as-is is really a rescue for a device that has fallen back to
  **software**, where the threshold drops to 8-15 Mbit/s. Without the number on
  screen "it always transcodes" reads as broken, so **Check this device** prints
  the crossover (`crossoverUplinkBps`) beside the verdict.
- **A proxy that saves nothing is never made, at any link speed**
  (`NO_GAIN_RATIO`, 0.83). Transcoding costs `S/E + P/U` against direct's `S/U`,
  so with P ≈ S direct is faster by exactly the encode AND keeps the
  full-resolution archive — there is no trade-off for the margin to bias. This
  started as a `height <= 720` short-circuit for clips:day output and only
  caught that; a long calm 1080p clip at a low bitrate has the same property and
  used to fall through to the arithmetic, where the 1.25 margin left a positive
  threshold of `E·0.35` at P/S = 0.9 — so below ~16 Mbit/s a clip whose proxy
  saved 10 % was still sent off to spend the whole encode. The 27 Nov test clip
  is exactly that case (23.6 MB in 35 s, proxy 8 % smaller) and its own test
  used to assert both "encoding first halves the bytes" and "the proxy came out
  the same size as the original", which cannot both be true of one clip.
- **`DIRECT_MAX_BYTES` (600 MB) is a hard ceiling**, and not for speed: one
  lucky sample off a 4 MB log upload can make cafe wifi look like a datacentre,
  and acting on that with a 2 GB file is an upload that cannot finish.
- **Throughput is a dual EWMA, fast and slow, and the LOWER is used** — the
  trick adaptive-bitrate players use on segment downloads. The fast average
  follows a link that genuinely changed; the slow one refuses to be talked into
  optimism by one burst. `navigator.connection` is deliberately unused: absent
  in Safari, a coarse bucket rather than a rate, and it describes the DOWNLINK.
- **Encode throughput is kept PER ENGINE.** WebCodecs (hardware) and
  ffmpeg.wasm (software) differ by 5-20×, and `generateProxy` falls back from
  one to the other silently, so one average mixing them describes neither.
- **It lives in `ssa-prefs`, not `ssa-db`** — a `DB_VER` bump is paid for by
  every versionless reader in the app and is absurd for a throughput average.
- A clip sent as-is is recorded as the **original** (`has_original`), because
  that is what it is. `upload-acceptance.ts` therefore passes a row delivered by
  EITHER route; demanding a proxy on every row reports the better outcome as the
  worse one.

**Why there is a browser transcode here at all**, when Mux, Cloudflare Stream,
Vimeo, Frame.io and Wistia all take the original and transcode server-side:
their users are not on a boat. Browser transcoding is the minority choice
everywhere and is taken for one reason, an uplink that is the constraint. What
the industry invests in instead is the TRANSFER — chunked, resumable, adapting
to the network (Mux Uploader has a `dynamicChunkSize`; Cloudflare asks for 5 MiB
chunks on a poor link and 50 MiB on a good one). **The local difference is
Bunny's encoding queue**: free encoding "may take anywhere from several hours to
multiple days" under load, so uploading the original and waiting for the ladder
to produce a 720p rung is right for quality and wrong for getting the day
watched. What makes a clip watchable here is the STORAGE copy, a progressive MP4
playable the moment its bytes land — and both strategies produce one, which is
what reduces the whole question to arithmetic.

**Bunny never upscales** — renditions never exceed the source resolution — so a
1080p upload with the full ladder yields 240p-1080p and the 720p rung comes free
*eventually*. `EnabledResolutions` is settable only on the TUS path, and only
the request that COMPLETES the upload is read.

**Flow B put a multi-GB archive file up as ONE PATCH.** `tus-js-client` 3.x
defaults `chunkSize` to **Infinity** — "the entire file will be sent in one
request" — and Flow B never set it. The resume record made it look resumable,
and across *attempts* it is, but inside that one request nothing is: a drop at
90 % loses the transfer, and a single multi-hour request is also the shape most
likely to be killed by a proxy, a sleeping laptop or the browser itself. Being
a DEFAULT, its absence has no symptom until a big upload on a bad link — which
is the one case the whole subsystem exists for — so `uploadFlows.test.ts` now
asserts a chunk size is passed.

`src/lib/uploadChunk.ts` sizes it from the measured link, and the rule is **a
chunk should take a few seconds to send** (`TARGET_CHUNK_SECONDS = 5`): too
small and the upload is latency-bound, a round trip per chunk on the link least
able to afford round trips; too large and a drop costs more than it needs to
while progress moves in steps too coarse to tell stalled from slow. Clamped to
**5 MiB-64 MiB** and aligned to 256 KiB. The floor, the ceiling and the
alignment are **Cloudflare's** numbers for their own TUS endpoint (5 MiB
minimum, 50 MiB recommended, 200 MiB refused, multiples of 256 KiB) — Bunny
documents no such constraints, so they are borrowed and defensive, not
measured against Bunny. At the London flat's 39.5 Mbit/s it comes out ~24 MiB,
which lands near **Mux UpChunk's 30 MB default** — reassuring, since the rule
was derived from "a few seconds" rather than reverse-engineered from the
number. **With no measurement it takes the FLOOR, not a guess**: an unmeasured
link is more likely to be bad than good, and a big first chunk on dock wifi is
the one mistake that cannot be undone cheaply.

**Both flows now take the same `uploadLock`**, so an archive copy and a proxy
can no longer halve each other's uplink — on a dock link that is the difference
between one finishing and neither. And `uploadFileToStream` returns
**`bytesSent`** (what actually moved) with `seconds`, which both callers feed to
the uplink estimate: these are the biggest transfers the app makes and so the
best evidence about the link, and Flow A's transcode decision rests on it.
Measuring the rate off `file.size` instead would report a link several times
faster than it is on any upload that RESUMED from an offset. The sample is taken
on failure too, since a transfer that died at 60 % still measured something
real.

**Bunny Storage cannot resume a PUT.** `uploadBlobToStorage` retries the whole
file three times with backoff and every attempt restarts from byte zero, so a
link that drops every few MB never finishes a large clip — measured on field
wifi, a 23.6 MB proxy failed twice. When the PUT gives up, Flow A falls back to
**resumable TUS**, which resumes from the server's own offset. It stays a
fallback: the Storage copy is what makes a clip watchable immediately, and
uploading both ways would double the uplink on every good connection to help a
bad one. An unfinished TUS upload survives until its `AuthorizationExpire` or
~48 h idle, whichever comes first, then 404s for ever.

**Encoding and uploading are PIPELINED** (`src/lib/phaseLocks.ts`): one
transcode at a time and one upload at a time, so clip N+1 encodes while clip N
uploads. The transcode lock is **required, not an optimisation** — ffmpeg.wasm
is a single instance with one virtual filesystem, so two at once would write
each other's files. Queue depth 2, because each clip waiting to upload holds a
~20 MB proxy in memory.

**THE HARDWARE ENCODER HAD NEVER RUN — ONCE — AND THE PROBE SAID IT WAS
WORKING.** `generateProxyWebCodecs` passed `fastStart: 'in-place'` to
mediabunny's `Mp4OutputFormat`, and that is **not a value mediabunny accepts**:
it takes `false | 'in-memory' | 'reserve' | 'fragmented'` and throws a
TypeError **from the constructor**, before a frame is read. `generateProxy`
catches any throw from the fast engine and falls back to ffmpeg.wasm, by
design — a slow clip beats a failed one — so every proxy this app has ever
made was **software**. Measured 28 Nov 2026: **62 s of CPU for a 60 s 1080p
clip, 3 MB/s of source**, where hardware should do 20-30.

Three things hid it, and the third is the one to learn from:
- the fallback is SILENT on purpose;
- the only record was a `console.warn`, in a console nobody had open;
- the module was imported as **`mb: any` behind a `@ts-ignore`** ("resolved at
  build time once mediabunny is installed" — it was installed), so tsc, eslint
  and every unit test in the repo checked **nothing** about the options. The
  import is typed now, which makes the same mistake a compile error.

**What the fix was worth, measured on the same clip on the same machine
(28 Nov 2026, M-series MacBook, 60 s of 1080p at 25 Mbit):** software
**3 MB/s** of source and a **62 s** encode, hardware **25 MB/s** and single
digits — **8.3×**, inside the 5-20× the comments had been claiming on borrowed
authority. It also moves the strategy back the other way: the crossover on a
51 Mbit/s link went from **22 Mbit/s to 191**, so a real clip is proxied again
rather than sent as-is, which is the right answer once the encode is nearly
free. Both halves of that behaviour are correct and they look opposite, which
is why the crossover is printed.

`webCodecsCanEncodeH264()` was never wrong: `VideoEncoder.isConfigSupported`
genuinely reported a working H.264 encoder. The engine died on its own options
object, which is why "✓ hardware encoder in this browser" sat beside a software
transcode for the life of the feature. `PROXY_FAST_START` is exported and
`proxyFastStart.test.ts` hands the real value to the real library — a mocked
mediabunny would have passed throughout.

**A device REMEMBERS the engine that ran, so the fix needed a version to
reach anybody.** `likelyEngine` trusts the remembered engine over the probe,
rightly — a silent fallback makes the probe optimistic by 5-20× in the one
direction that skips a proxy the link needed. But the memory outlives the code:
every device still held `ffmpeg` at 3 MB/s, which on a 50 Mbit link says "send
it as it is", so the repaired engine would never have been tried.
**`PROXY_PIPELINE_VERSION`** is stamped on the record and a mismatch discards
it (a bare string, the pre-version shape, is discarded too) — same pattern and
same reason as `SAILTRIM_VERSION`. Bump it for any change that could alter
which engine runs or how fast.

**And the fallback REASON now reaches the upload log** (`fallbackReason` on
ProxyProgress → RenditionProgress → a ⚠ line). The symptom used to be "the
upload is slow today" with the cause unreachable.

**Nothing is installed for any of this**, which is why **Check this device** (in
the Upload tab) exists: the encoder is either the browser's own hardware one or
a runtime download from unpkg.com, and no folder has to exist. Only the absence
of BOTH encoders blocks; Safari is a warning (no folder picker, but Import files
works); a private window blocks IndexedDB, which is fatal.

**A clip reaches the cloud by exactly TWO flows, and `src/lib/uploadFlows.ts`
is the whole architecture** — read it before touching anything that uploads.
**A** is the proxy (720p; Storage PUT, then `videos/fetch` pulls it into Stream;
ladder is the LIBRARY DEFAULT because `videos/fetch` takes no encoding options);
**B** is the archive original (TUS straight to Stream with `EnabledResolutions:
FULL_LADDER`, behind the Upload originals button). Flow A has ONE entry point,
`uploadClipProxy()`, and four callers — the watch folder, Push to Cloud, the
"Sync proxies" queue and the per-clip panel. There used to be a third flow
inside `syncSessionToCloud` that uploaded full-resolution clips into
`bunny_stream_id`, the column `resolveLegacy()` tries last, so nothing ever
played them: 69.7 GB, cleared by 0107. It is gone, that function is
`syncSessionDataToCloud` and uploads DATA only, and
`src/lib/__tests__/uploadFlows.test.ts` asserts the shape against the source
tree — a failure there means a new upload path appeared, which is how every
bug in this area has started.

**The `ssa-videos` pull zone refuses a LOCALHOST referrer, so half the media
is 403 in local dev and fine in production.** Measured 26 Nov 2026 on one
signed document URL:

| `Referer:` sent | |
|---|---|
| *(none — curl, a server-side fetch, `/_next/image`)* | **200** |
| `https://ssa.wvsailing.co.uk/…` | **200** |
| `http://localhost:3000/` | **403** |
| anything else | **403** |

That is Bunny's **Allowed Referrers** list (Pull Zones → ssa-videos →
Security), which passes an EMPTY referrer and blocks any set referrer not on
it — not "Block Direct URL Access", which does the opposite. Which is exactly
why it has never been noticed: everything that reads Storage server-side sends
no referrer and sails through.

It hits anything the BROWSER fetches from `signBunnyUrl()`
(`BUNNY_PULL_HOST` + `BUNNY_TOKEN_AUTH_KEY` — nothing to do with
`storageHost()`, which addresses the Storage API): regatta documents (an
iframe/img straight at the signed URL, the visible symptom), a photo's
thumbnail_url and original_url, a proxy/original served as a signed Storage
MP4, and `/api/share/<token>`. It does NOT hit **video playback**, which comes
off the *Stream* zone `vz-894f7919-3e6.b-cdn.net` — a different zone that does
allow localhost (206 from the page) — nor photo thumbnails drawn through
`/api/bunny/image`, which proxies the Storage API with the AccessKey and has no
referrer check at all. So "photos fine, documents broken" is the signature.

Fixed 26 Nov 2026 by adding **`localhost:3000`** to that zone's Allowed
Referrers (Pull Zones -> ssa-videos -> Security). **The PORT is part of the
match and so is a trailing dot** — measured, after two entries that looked
right and did nothing: `localhost.` only matches a referrer whose host is
literally `localhost.`, which no browser sends, and plain `localhost` matches
`http://localhost/` but NOT `http://localhost:3000/`. So a different dev port
needs its own entry. Everything else still 403s, which is the point.

Do NOT instead proxy this media through the app the way `/api/bunny/image`
does — a 1 MB PDF would fit, a photo original or a clip would not (Vercel's
~4.5 MB response cap).

## Bunny credentials

`BUNNY_STORAGE_API_KEY` is **read-only**; `BUNNY_STORAGE_WRITE_KEY` is the
read/write zone password and the only thing that can upload. Leaving the write
key out of `.env.local` makes the app and scripts structurally read-only against
Bunny, which is a sensible default for a laptop that is not uploading.
`.env.example` lists all ten `BUNNY_*` variables and where each comes from.
