---
trigger: always_on
---

# Choir OMR app rules (Always On)

## General
- TypeScript only.
- Keep diffs small; do not mix refactors with features.
- Prefer explicit, boring code over clever code.

## Security
- Treat PDFs as untrusted.
- Enforce max upload size and page count limits.
- Store uploads under a temp directory with randomized names.
- Never serve raw uploaded PDFs directly; only derived artifacts (MusicXML/JSON) if needed.
- Log safely: avoid dumping full file contents.

## Dependencies
- Do not add heavyweight system/native deps without asking (Audiveris, Java runtime, image tooling).
- Prefer containerized extraction.

## Architecture discipline
- All extraction goes through `Extractor` interface.
- Maintain `shared/` as the source of truth for:
  - NormalizedScore types
  - patch operations
  - parsing/scheduling utilities

## Playback
- Playback engine must be behind an abstraction so we can replace Tone.js with samples/SoundFont later.

## Editing
- Edits are represented as patches (operations) and can be replayed deterministically.
- Never mutate the parsed score in-place without tracking patch history.

## Artifacts-first process
- Produce docs/architecture.md and docs/plan.md before major coding.
- Update docs/decisions.md for any library/tool choice.