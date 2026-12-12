# Decision Log

## 2026-02-13: Initial Tech Stack Selection
- **OMR Engine:** Audiveris (CLI) for open-source optical music recognition + Tesseract OCR for text/lyrics.
- **Rendering:** OpenSheetMusicDisplay (OSMD) for MusicXML rendering.
- **Playback:** Tone.js / Web Audio API for browser-based synthesis.
- **Backend Framework:** Fastify (Node.js) with local filesystem job storage for MVP.

## 2026-12-10: Modernization & Practical Choir Practice Decisions
- **Authoritative MusicXML DOM + Read-Only `NormalizedScore` Projection:**
  - **Context:** Regenerating full MusicXML from a simplified `NormalizedScore` drops beams, ties across barlines, `treble-8vb` tenor clefs, mixed meters (`4/4` ↔ `7/8`), dynamics, and layout.
  - **Decision:** Keep MusicXML as the authoritative artifact. Assign stable `id` attributes to `<note>` elements upon import/OMR extraction, apply `EditPatch` operations deterministically to the XML DOM (`@xmldom/xmldom`), and project `NormalizedScore` from that revision.
- **MusicXML / `.mxl` First-Class Import Alongside PDF OMR:**
  - **Context:** OMR on complex 8-part choir scans often needs occasional human touch-ups (e.g., MuseScore Studio), and choir practice features must work immediately even when Docker OMR is offline.
  - **Decision:** Support `.musicxml`/`.xml`/`.mxl` import (`jszip` + `META-INF/container.xml`) directly via `/api/import` and shipped rehearsal fixtures in `samples/`.
- **Pre-OMR Red-Channel Highlighter Removal (`PyMuPDF` + `Pillow` + `NumPy`):**
  - **Context:** Real choir PDFs like `Jingle bells.pdf` (30 MiB, 14 pages, iOS scan) have yellow highlighter drawn directly over the singer's staff (`A2`).
  - **Decision:** Rasterize PDF pages at 300 DPI inside `omr-worker`, extract the Red channel (yellow highlighter maps near white while black ink stays black), deskew, and rebuild a clean multi-page PDF for Audiveris `5.11.0` inside Docker (`--platform linux/amd64`, `--network=none`). Raised upload limit from 20 MiB to **50 MiB** (20 pages max).
- **Audio Architecture (`smplr` + Web Audio Fallback Behind `AudioProvider`):**
  - **Context:** Sampled grand piano (`smplr` `SplendidGrandPiano`) gives crisp rhythmic attacks for learning choir entrances, while a zero-network Web Audio polyphonic piano/choir/sine fallback guarantees offline rehearsal reliability.
  - **Decision:** Implement `ChoirAudioEngine` behind `AudioProvider` using a single shared `AudioContext`, per-part `GainNode` mixer (live mute/solo/volume/octave shift without restarting playback), and lookahead scheduling.
- **Tablet Compatibility (iPad mini 4 / iPadOS 15.8, iPad mini 5, OnePlus Pad Go):**
  - **Context:** iPad mini 4 caps at Safari 15.6. Tailwind CSS v4 requires Safari 16.4+, and `crypto.randomUUID()` is undefined over non-HTTPS local LAN HTTP (`http://<mac-ip>:5173`).
  - **Decision:** Pin **Tailwind CSS v3.4.x**, set Vite `build.target: ['es2020', 'safari15']`, use a pure-JS `generateId()` helper instead of `crypto.randomUUID()`, avoid ES2023+ array methods, unlock `AudioContext` synchronously inside click handlers, and use ≥44×44px touch targets.

## 2026-12-12 · Device practice and offline access

- Keep personal settings and named passages in versioned localStorage entries by job or sample. Persist the measure number on transport transitions. Score edits remain separate.
- The production service worker caches the app shell and hashed assets. Cache Storage holds only scores explicitly downloaded through the library, excluding diagnostic logs and source PDFs. Offline copies are read-only and refreshed manually. No API responses are intercepted by the worker.
- Use OSMD instrument visibility for the selected staff while scheduling the full ensemble. The pitch cue follows the selected sound and respects the selected part's octave shift.

## 2026-12-12 · Rehearsal editions

Save reviewed MusicXML as a separate read-only job with its source revision, voice suggestion, instructions and ordered passages. Keep the draft and its patch history. The server serializes edits in a single process and compares the client's expected revision. The in-memory checkpoint can be rebuilt from the stored XML and patch list.

Export selected editions as a standalone HTML book using the production player's JS and CSS. Embed the music and instructions, omit server logs and exclude personal browser practice data. The book uses local synthesis. This format is intended for private offline distribution and offers no copy protection.

## Rehearsal library and hosting

- Immutable editions, draft history, a versioned rehearsal plan and reports use the single-process file store. Device practice settings use local storage. Offline scores are selected explicitly in Cache Storage.
- pdf-lib assembles browser-normalized JPEG pages without sending camera metadata to the worker. Audiveris receives one selected lyric language per job.
- Hosted deployments use random choir keys, SHA-256 digests and transient role sessions. Only directors can import or manage drafts. The server checks authorization independently of the visible controls.
- A systemd socket runs the same scanner filesystem on hosts without Docker. The service has a private network and bounded memory and runtime.

- An edition retains its draft ID and revision. An optional series ID groups explicitly linked reimports. Existing editions use their draft ID as the group. Loop transfer requires confirmation for each passage, including when a printed bar label matches.

- Hosted directors can issue individual singer keys. The app writes a private roster of display names, creation dates, IDs and key digests, separate from the server-managed bootstrap keys and musical backups. Revoke removes a roster entry and its live sessions. The app never sends invitations automatically.

## 2026-12-12 · A cappella rehearsal

Use four synthesized voices per staff with section-specific vowel resonances and independently varied vibrato. Cache up to 64 stereo loops for live playback. The mono WAV renderer uses the same voices and phrasing. This keeps practice available offline without sending scores to a service. Load piano samples only when a piano mode is selected. Keep existing song preferences and start new songs on Ah.

## Recorded voices and solo practice

Classical is the new default for unsaved songs. Preserve earlier sound selections. Include the small, attributed [VocalSet instrument](../THIRD_PARTY.md) inside the player bundle so rehearsal books work without a sample server. Store attribution in sampled WAV files as RIFF metadata. Recorded voices sustain vowels, while local speech voices can read the words of a paused bar separately.

The solo pitch check estimates the fundamental of a single held note and compares it to the selected entrance, including octave changes. A microphone session starts on request, stops on navigation or after 30 seconds, and keeps no recordings.

## Sung rehearsal guide

Use the scheduler's existing note IDs to match MusicXML syllables to pitches and durations, including ties. Render each guide note with local formant synthesis. Keep the attack and closing consonants inside the note duration and compress them at fast tempos. Carry vowels across contiguous notes of the same staff and voice. Use the selected verse where available and the first verse for parts without that verse.

This opt-in mode shares its renderer between Web Audio and WAV export. It requires no speech service, microphone, remote model or recordings of choir members. Pronunciation uses approximate language rules and can be unreliable when syllables are missing or incorrectly split.

## Natural singing guides

Generate English phrases locally with an optional CHiAKi installation. Restrict each pack to one immutable edition by checking the SHA-256 digest of its base MusicXML. Send audio with that edition through the existing library, book and offline flows. Match segments by scheduled note ID and use waveform overlap to change speed while retaining pitch. The model stays off the server and tablet.

For other material the live player blends recorded vowels with the existing consonant synthesis. Both playback paths share the WAV renderer and follow the same part settings.
