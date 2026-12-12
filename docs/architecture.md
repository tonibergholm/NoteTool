# Architecture Review (Updated 2026-12-10)

## Overview

**Choir Noter (NoteTool)** is a choir practice web application that turns scanned choir sheet music (PDF) and digital scores (MusicXML / `.mxl`) into an interactive rehearsal workspace. It renders scores in the browser with **OpenSheetMusicDisplay (OSMD)**, synthesizes and plays back multi-part audio behind an **`AudioProvider`** abstraction (using `smplr` SoundFonts + Web Audio synthesis fallback), extracts notation from scanned PDFs via containerized **Audiveris 5.11.0** preceded by PyMuPDF red-channel highlighter removal, and supports deterministic manual corrections (`EditPatch`) on the authoritative MusicXML score.

## Components & Data Flow

### 1. Frontend (`/frontend`)
- **Tech:** React 19, Vite 8 (`target: ['es2020', 'safari15']`), TypeScript, Tailwind CSS v3.4 (chosen intentionally over v4 so iPad mini 4 on iPadOS 15.8 / Safari 15 renders reliably).
- **Responsibilities:**
  - **Score Input Modal:** Upload PDFs (OMR extraction with polling), upload `.musicxml`/`.xml`/`.mxl` directly (instant load), or load built-in rehearsal fixtures.
  - **Score Canvas:** Wraps `opensheetmusicdisplay@3.0.0` (SVG backend). Never calls `osmd.render()` on cursor movement, mixer gains, or tempo changes; only re-renders on XML revision or zoom change.
  - **Audio Engine (`AudioProvider`):** Real-time Web Audio per-part mixer (`GainNode` + limiter), lookahead scheduler (`audioCtx.currentTime`), sampled piano (`smplr` `SplendidGrandPiano`) + Web Audio piano/choir/pure-tone fallback, meter-aware metronome + count-in, and per-part octave shift (`-1 / 0 / +1`).
  - **Choir Practice Controls:** "My Part" selector, presets (*My Part Loud*, *Solo My Part*, *Mute My Part*, *All Balanced*), A–B measure range loop, tempo percentage/BPM controls, tap-a-measure seek, and 44×44px+ tablet-first touch targets.
  - **Edit Mode & Inspector:** Tap any note to adjust pitch/accidental, duration (transactional), lyric syllable, or target part via `EditPatch`.
  - **Diagnostics Drawer:** Displays OMR engine, preprocessing stats, page count, warnings, logs, and MusicXML / JSON export buttons (supporting MuseScore Studio round-trips).

### 2. Backend (`/backend`)
- **Tech:** Node.js 24, Fastify 5, TypeScript.
- **API:**
  - `GET /api/health`: Health check + OMR Docker worker availability.
  - `GET /api/samples`, `GET /api/samples/:id`: Built-in choral fixtures.
  - `POST /api/import`: Instant `.musicxml` / `.xml` / `.mxl` import into a patchable job record.
  - `POST /api/upload`: Streaming multipart PDF upload (validates `%PDF-` magic bytes, 50 MiB limit, 20-page limit, randomized temp/job directory, never serves raw PDFs).
  - `GET /api/jobs/:id`: Returns `ScoreJobRecord` (status, progress, stageLabel, diagnostics logs).
  - `GET /api/jobs/:id/result`: Returns `ScoreResultPayload` (`job`, `musicXml`, `score`, `patches`).
  - `POST /api/jobs/:id/patch`: Applies an `EditPatch` transactionally to `base.musicxml` + patch log.
  - `DELETE /api/jobs/:id/patches/last`: Undoes the last `EditPatch`.
  - `GET /api/jobs/:id/musicxml`: Downloads the patched `.musicxml` file.
- **Job Queue & Storage:** Single-concurrency in-memory extraction queue with file-backed job state under `backend/data/jobs/<jobId>/`. Completed imports and scans persist. Startup cleanup expires failed jobs and unused samples after seven days by default (`JOB_TTL_MS`, measured from directory modification).

### 3. OMR Worker (`/omr-worker`)
- **Pre-OMR Preprocessing (`preprocess_and_omr.py`):**
  - Rasterizes PDF pages at 300 DPI using PyMuPDF (`fitz`).
  - Optional red-channel extraction removes yellow/warm highlighter strokes (e.g., highlighted Alto 2 staves) while preserving black notation ink.
  - Performs gentle illumination normalization and small-angle deskew, then emits a clean multi-page PDF so Audiveris preserves cross-page book/part context.
- **OMR Engine (`AudiverisExtractor` behind `Extractor`):**
  - Runs Audiveris `5.11.0` headless inside an isolated Docker container (`--network=none`, `--platform linux/amd64`, `--memory=4g`).
  - Exports `.mxl`/`.xml`, unpacks via `jszip`, and feeds MusicXML to the shared parser.

### 4. Shared (`/shared`)
- **Authoritative MusicXML + Projection Architecture:**
  - Rather than regenerating full MusicXML from a lossy JSON model (which drops beams, ties, clefs such as `treble-8vb`, mixed meters `4/4` ↔ `7/8`, and layout), MusicXML remains the source of truth.
  - On import/extraction, `parseMusicXml` injects deterministic `id` attributes onto `<note>` elements (`baseAnnotatedXml`) and derives a read-only `NormalizedScore` projection using quarter-note timing (`xmlDuration / divisions`).
  - `applyPatches(baseAnnotatedXml, patches)` replays `EditPatch` operations deterministically onto the XML DOM (`@xmldom/xmldom`), validates bar-capacity/tie invariants transactionally, and re-projects `NormalizedScore`.
  - `reviewBars` compares the current projected measure duration and note ends against the meter. The client recomputes the report on load, edit and undo. Candidates are advisory and never rewrite the source.
  - `buildPlaybackTimeline` merges tied notes into sustained audio events while emitting cursor stops for every tied beat and meter-aware metronome clicks.

## Security & Constraints
- **Uploads:** Max size **50 MiB** (accommodating 30+ MB multi-page phone scans such as `Jingle bells.pdf` at 30 MB / 14 pages), max **20 pages**, `%PDF-` header verification, separate job directories, raw PDFs never exposed via HTTP. The queue removes the source PDF when processing finishes. Interrupted uploads may remain after a crash.
- **Container Isolation:** `docker run --rm --network=none` with explicit argument arrays (zero shell interpolation).

## December 12 practice update

The default screen uses PracticeBar, a mixer drawer and ScoreCanvas. Tools opens the preparation controls. The audio clock publishes bar and count-in transitions. The scheduler queues the next loop boundary ahead of the audible position. The selected staff follows the bar, and focus mode re-engraves only the selected instrument.

The production build includes an offline worker at the site root. The shell can launch without the server. On a failed server load the client tries the last downloaded piece or another available download, with an explicit Offline label. The browser library stores opt-in score snapshots separately from per-piece preferences. Clearing browser data removes both. The single-host API still assumes trusted users.

### Rehearsal flow

A draft result includes a revision derived from its ordered patches. The UI supplies this value in `If-Match` on edits, undo and `POST /api/jobs/:id/edition`. A stale revision receives HTTP 409. The edition stores its own MusicXML snapshot. `GET /api/rehearsal/:id` accepts a specific edition ID or `latest`. Singer links load only that edition. The main library and API still assume a trusted network.

Browser practice data is keyed by piece and includes notes keyed by part and sequential bar. A downloaded HTML book reads embedded editions and bypasses startup API calls and service worker registration. The production web app separately supports explicit device copies on localhost or HTTPS.

## Current rehearsal deployment

The [installation guide](../deploy/README.md) describes the optional hosted path, director and singer access, server-side scanner and persistent data directories. Photo imports use JPEG pages with a 50 MiB combined default. The completed library survives temporary import cleanup. See [the README](../README.md) for current workflows and backup commands.
