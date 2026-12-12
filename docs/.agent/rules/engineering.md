---
trigger: always_on
---

# Engineering rules (Always On)

- TypeScript everywhere.
- Prefer small, reviewable commits/diffs. Do not refactor unrelated code.
- No heavy system dependencies without asking first.
- Backend must treat uploads as untrusted:
  - limit size
  - store in temp directory
  - randomize filenames
  - never serve raw uploaded PDFs directly
- Keep extraction behind an interface: Extractor { extract(pdfPath) -> MusicXmlResult | FallbackResult }.
- Always update docs/decisions.md when choosing a library or data format.
- Add minimal tests for critical logic (parser, scheduler).