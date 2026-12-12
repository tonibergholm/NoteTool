# Project Plan (Updated 2026-12-10)

## Milestones

### Milestone 0: Repo Cleanup & Unified Monorepo
- [x] Archive legacy V1 Next.js prototype in root Git commit (`Jingle bells.pdf` gitignored)
- [x] Remove legacy V1 code and nested empty `docs/.git`
- [x] Scaffold npm workspaces (`shared`, `backend`, `frontend`) + `omr-worker` + `samples`

### Milestone 1: Shared MusicXML Engine & Choir Fixtures
- [x] Create 8-part `samples/jingle-bells-excerpt.musicxml` (`4/4` ↔ `7/8`, `G8vb`, ties) and `samples/simple-satb-choral.musicxml`
- [x] Implement authoritative MusicXML ID annotation, `NormalizedScore` projection, `.mxl` unzipper, `EditPatch` DOM patcher, and beat→second playback timeline scheduler
- [x] Unit tests in `shared/` for parsing, transposition, mixed meters, ties, and transactional patches

### Milestone 2: Fastify Backend & Containerized Audiveris Worker
- [x] Build `omr-worker` Docker image (Ubuntu 24.04 + Audiveris 5.11.0 + Tesseract + PyMuPDF red-channel highlighter removal)
- [x] Implement `AudiverisDockerExtractor` behind `Extractor`, streaming upload validation (`%PDF-`, 50 MiB, 20 pages), job queue, sample/import endpoints, and patch APIs
- [x] Backend integration tests via `fastify.inject()`

### Milestone 3: Tablet-First Choir Practice App (`frontend`)
- [x] Vite + React 19 + Tailwind v3.4 (`safari15` / ES2020 target for iPad mini 4)
- [x] `ChoirAudioEngine` behind `AudioProvider` (`smplr` `SplendidGrandPiano` + Web Audio fallback, live per-part mixer, octave shift, A–B loop, meter-aware metronome + count-in)
- [x] `ScoreCanvas` (OSMD 3.0.0, measure tap-to-seek, 60fps cursor sync, Edit Mode note tap)
- [x] `VoiceMixer`, `EditInspector`, `UploadModal`, and `DiagnosticsDrawer`

### Milestone 4: Live Verification on `Jingle bells.pdf`
- [x] Build `notetool-omr:5.11.0` Docker image and test red-channel preprocessing + Audiveris extraction on `Jingle bells.pdf` page 1
- [x] End-to-end API smoke test (`upload` -> `poll` -> `result` -> `patch` -> `musicxml` download)
- [x] Full `typecheck`, `test`, and `build` verification across all workspaces
