---
description: End-to-end agentic workflow for building a containerized web app that extracts choir parts from scanned PDFs and supports playback + manual correction.
---

---

## Step 0 — Clarifying questions (max 5)
Ask only questions that impact architecture:
- expected input variety (single staff per part? piano reduction? page count?)
- language/lyrics hyphenation expectations
- acceptable OMR latency per page
- how edits should persist (per upload? saved projects?)
- supported browsers

## Step 1 — Architecture artifact (STOP for review)
Create `docs/architecture.md` covering:
- components: frontend, API, worker, storage
- data flow: upload → job → OMR → MusicXML → normalize → render/play/edit
- Extractor interface and fallback strategy if OMR fails
- security: untrusted uploads, file limits, sandboxing, container isolation
- observability: logs, progress, diagnostics panel
- risks + mitigations:
  - OMR accuracy on scans
  - lyrics alignment
  - multi-voice measures / ties / slurs
  - performance for large PDFs

End with a “Review checklist” section.
STOP and request approval.

## Step 2 — Implementation plan artifact (STOP for review)
Create `docs/plan.md` with:
- milestones (vertical slices)
- acceptance criteria for 4 key flows:
  1) upload→progress→render
  2) part select→playback→highlight
  3) edit pitch/duration/lyric→save→replay
  4) diagnostics panel
- time-boxed scope for MVP vs next

STOP and request approval.

## Step 3 — Repo scaffold
Create monorepo structure:
- `frontend/` React + Vite + TS
- `backend/` Fastify + TS
- `shared/` types + normalized model + parsers
Add root scripts for dev + build.

Add `docs/decisions.md` and `docs/editing.md` placeholders.

## Step 4 — Vertical slice with synthetic MusicXML
- Add a tiny, generated sample MusicXML in `samples/`
- Frontend:
  - render via OSMD
  - implement part selector
  - implement playback via Tone.js
  - highlight currently playing notes (best-effort; document limitations)
- Backend:
  - serve the sample result as if it were a completed job

Use browser agent to capture screenshots.

## Step 5 — Job system + upload plumbing
- Implement `POST /api/upload`, `GET /api/jobs/:id`
- Add a simple in-memory queue for MVP (document swap to Redis/BullMQ later)
- Store temp files safely, enforce max size, sanitize names

## Step 6 — Audiveris integration (ASK before heavy deps)
Propose the Audiveris container/binary strategy:
- separate worker container vs embedded in backend
- how to invoke CLI, capture logs, parse output
ASK for explicit approval.
After approval:
- implement `AudiverisExtractor` behind `Extractor` interface
- extract to MusicXML and attach warnings/diagnostics

## Step 7 — NormalizedScore + manual edits
- Implement MusicXML → NormalizedScore parser (minimal but robust)
- Implement patch model:
  - updateNotePitch
  - updateNoteDuration
  - updateLyricSyllable
  - reassignNotePart (optional for MVP, but plan for it)
- UI “Edit mode”:
  - click note → inspector panel
  - save patch → update normalized score
  - rerender and replay from normalized score

## Step 8 — Diagnostics panel
Show:
- OMR logs
- extraction warnings
- summary metrics (#parts, #measures, lyric items)
Add “download MusicXML” and “download normalized JSON” buttons.

## Step 9 — Tests + docs
- Unit tests in `shared/`:
  - parser basics
  - patch apply
  - scheduler beats→seconds
- README:
  - docker compose up
  - how to run without Audiveris (synthetic sample)
  - known limitations and next steps (choir samples, better OMR, persistence)

## Step 10 — Final validation artifacts
Use browser agent to produce:
- upload/render screenshot
- playback/highlight screenshot
- edit inspector screenshot
Optionally short recording.