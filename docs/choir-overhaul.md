# NoteTool overhaul for a working choir

December 12, 2026 · Current assessment and proposed roadmap

**The first release should let a singer open this week's piece, hear the correct entrance, practice a difficult passage and return to it tomorrow.** One person prepares and checks each arrangement. Every singer benefits from that work. Start with Alto 2 because the local scan highlights that staff, then test with a second section before committing to the design.

## Release verification

The hosted build now has director and singer access, multi-page photo imports, seven lyric languages, permanent scores, offline practice, correction reports and rehearsal plans. See the [score support matrix](score-support.md) before publishing arrangements. Automated playback tests cover ten loops in mixed meter at both 75% and 100%. The browser test exercises offline restart, reconnecting and explicitly opening a newer revision.

The full pilot arrangement remains a private draft. A staff-position comparison led to pitch and tie corrections. Review now highlights unusual sung registers alongside timing disagreements. One listener confirmed the entrance exercise on the iPad mini. A second section and a week of rehearsal use remain to be evaluated. The following notes describe the initial assessment.

## Initial pilot update, December 12

The local rehearsal edition covers bars 1–16 of Jingle Bells across eight parts. The transcription follows the first two pages, with 7/8 in bars 5, 8, 10 and 13. It targets pitches, syllables and timing. It omits some articulation, dynamics and print layout. Keep the full extraction as a draft. The rest of the arrangement still needs a musical check.

For the first rehearsal, listen to Alto 2 in isolation at 65% through bars 4–8. Repeat with the choir, then mute Alto 2. Ask the singer to locate bar 5, switch to lyrics, add a reminder and find it after reopening. Check for pitch or syllable discrepancies against the paper score before extending the edition.

The assessment below records the starting point. The pilot adds timing review, a compact player, browser practice settings, offline copies, read-only editions, an HTML book, revision checks and automated tests. Remaining priorities include checking the rest of the music, editor access control before broader hosting, reliable interrupted-import recovery and richer interpretation of repeats and shared staves.

## What to keep

Keep React, Fastify, the shared TypeScript music engine and the existing extraction and audio interfaces. MusicXML as the original editable source, replayable corrections, direct MXL import, OSMD notation, sampled piano with a synthesized fallback, mixed meters, ties, highlighter removal, staff highlighting and the four mixer presets are valuable. Preserve the MuseScore handoff for structural repairs. No rewrite or new hosted service is required to pilot this.

## What the current app misses

| Priority | Observed behavior and consequence | First change |
| --- | --- | --- |
| Critical | A completed scan can teach incorrect timing. The parser takes meter from part one and uses the longest part span as bar length. The queue checks for empty output but misses musical disagreements. | Add a review report with specific measures, affected parts and an audition button. Keep scans in draft until reviewed. |
| Critical | In Chrome the sample still showed “Count-in (Bar 1)” after five seconds. Pause immediately showed bar 3 in 7/8. The canvas polls the clock while the toolbar relies on occasional notifications. | Publish count-in, bar, meter and tempo changes from the same clock. Test while playing. |
| Critical | The saved list contains temporary jobs. Startup cleanup defaults to seven days by directory modification time, despite the 24-hour documentation. Loading a piece reselects A2 or the first part, resets the mix and range, and startup opens the newest completed job across users. | Separate permanent pieces from imports. Store each singer's last piece, part and practice settings independently. Offer backup and restore before migration. |
| High | In the production build the music pane began 492 px down a 390 × 844 phone, 348 px down a 768 × 1024 tablet and 238 px down a 1024 × 768 tablet. At phone size the initial view showed upper voices while A2 was selected. | Give the score the screen. Collapse preparation tools and center the selected staff. |
| High | A mixer channel corresponds to an XML part. Shared soprano/alto staves, divisi and piano reductions can defeat isolation. Multi-section merge matches by position, pads missing trailing staves and omits extra ones. | Preview a staff and voice map. Require confirmation for ambiguous or changing layouts and preserve unmatched material for review. |
| High | Playback follows written order, uses sequential bar indices, reads one lyric verse and assumes 2+2+3 accents in 7/8. A conductor's printed bar or repeat may lead somewhere else. | Preserve printed labels, pickups, rehearsal marks and verse numbers. Support common repeats and endings, expose unsupported jumps, and allow beat grouping per passage. |
| High | Pausing stores seconds. Changing tempo while paused rebuilds timing without remapping those seconds. Resume skips earlier attacks, including sustained notes. Loop wrap waits for a scheduler tick past the boundary. | Store position as a musical beat, resume held notes for their remaining duration and schedule across loop boundaries. Test slowdowns and repeated loops. |
| High | There is no distinction between a singer's practice session and an editor's master. Part rename and base BPM create shared patches. Concurrent edits can overwrite each other. | Keep rehearsal changes personal. Publish immutable revisions, restrict draft changes to editors and check the expected revision on save. |
| High | Extraction waits in memory. An existing job still says extracting with a PDF left in uploads. A process restart loses queue state. Uploads buffer whole files and the worker independently fixes its limit at 20 pages. | Reconcile interrupted jobs at startup, support retry/cancel and clean orphan files after a documented recovery window. Stream uploads and share one limits policy. |
| Medium | Replay parses the whole score repeatedly. One local run on the 14-page score took about 0.22 s for zero patches, 0.62 s for one, 2.26 s for five and 4.39 s for ten lyric patches. This is synchronous work before rendering. | Checkpoint the latest validated XML, apply only the next edit, and retain the original plus history for reconstruction. Verify equivalent export and undo. |
| Medium | Local XML fallback works in an already loaded app. There is no complete offline launch and library flow. The initial JS bundle is 2.02 MB minified, 557 KB gzip. | Cache a selected published revision and essential assets, provide a verified offline indicator, defer editor code and profile long scores on real hardware. |
| Medium | Automated tests cover shared logic and the API with a substitute extractor. The frontend, audio clock, worker and device experience lack comparable coverage. | Add browser and audio tests, worker fixtures, a repeatable scan benchmark and CI. Replace unmeasured README accuracy, device and frame-rate claims with tested results. |

### Evidence from the choir score

I inspected an existing unedited 14-page Jingle Bells extraction with normalized part names. It contains eight parts, 114 measures and 4,035 non-rest notes. Diagnostics reported no warnings. Comparing the projected duration with beats × 4 ÷ beat type flagged 51 long and three short bars. These are **review candidates**. Pickups, intentional irregular measures and missed meter changes can all produce a flag. The count cannot establish note accuracy.

| Printed bar | Source PDF | Saved projection | Why it matters |
| --- | --- | --- | --- |
| 5 | 7/8 | 7/8, 3½ quarter beats | Useful control case. |
| 6 | 4/4 | 7/8, five quarter beats for A2 and four for every other part | A2 extends the entire bar. Changing meter alone will leave a duration problem. |
| 10 | 7/8 | 4/4, 4½ quarter beats | Check both the meter and the note span before practicing the next entrance. |
| 14 | 4/4 | 7/8, four quarter beats | The span works but the displayed meter is misleading. |

The highlighted A2 line also has words in bars 5–8 where the projection has no syllables. Review the two tenor clefs independently. The extracted T1 and T2 differ in octave treatment. Check the original before applying an octave change.

**Reproduction.** Use the shared parser on a private copy of the saved base MusicXML. Compare each measure's durationQuarters with its declared length using a tolerance of 0.01 quarter beats. Compare per-part note ends relative to the measure start. For the timing benchmark, replay 0, 1, 5 and 10 update_lyric patches against the same A2 note in memory. Keep the scan and derived music out of version control. Use a short original synthetic fixture reproducing these timing patterns in CI.

## The experience to build

### Singer

1. **This week** shows the next rehearsal, a short director note, pieces in rehearsal order, downloaded status and a prominent Resume button. On first use, choose a section and audition its starting pitch. Confirm the choice if a piece splits or combines voices.
2. **Practice** opens on the selected line with one system of context where space allows. Use the existing warm paper and amber highlight. Add a visible part label and cursor shape so color is optional. Offer full score, my staff with lyrics, and large lyrics with current syllable and next entrance. Keep play/pause, back one bar, speed, loop and part within thumb reach. Put advanced mixing in a drawer.
3. **Learn a passage** by tapping the first and last printed bars or a rehearsal letter. Hear the starting note and a one-bar lead-in, then loop the passage. Show rests remaining before the entrance. Save a named loop. Let the singer progress through “Only me”, “Me with choir” and “Choir without me” without losing position. Offer a gradual speed increase on successful repeats when requested.
4. **Return** to the same revision, bar, tempo, mix and zoom. Surface updated music with a change note. If bars have moved, ask the singer to remap the loop. Never silently play a different passage.

### Director or score preparer

1. Import MusicXML/MXL first where available. For scans, preview page range and highlighter settings. Keep the raw PDF local to the preparer's device for comparison or request it again later. Use the existing isolated worker for recognition.
2. Confirm part names, shared voices, octave, opening pitch, meter changes, beat grouping and tempo. Group warnings by likely cause so a missed time signature can resolve several flags. Show a reference crop alongside the rendered measure, audition one bar either side and offer undo/redo. Include meter correction and note/rest repair or route to MuseScore with an explicit reimport and comparison.
3. Publish a checked revision with a short instruction, such as “A2, practice bars 5–12 at 75%, then try without piano.” Share a private link or QR code to that passage. A singer can report a wrong note with the bar and part already attached. The director can correct it once, republish and roll back.
4. For a piece that cannot be transcribed reliably in time, offer an approved reference track with timed markers or a downloadable practice mix. Label which features are available. Never imply that an ordinary recording can isolate every singer.

## Delivery order and release gates

Each row is a separately testable increment. Estimates are provisional solo developer days, assuming one choir and existing infrastructure. Re-estimate after the first real device trial.

| Phase | Scope | Gate |
| --- | --- | --- |
| 0 · Preserve work and establish a reference, 1–2 days | Back up existing bases and patches before starting the normal server. Add a read-only import report and a hand-checked bars 1–16 reference. Ask the director which formats and languages recur, who prepares music and how singers receive it. | Restore one complete project from backup. Confirm the four example bars against the printed music. |
| 1 · Trustworthy excerpt, 3–5 days | Correct the excerpt in MuseScore, compare on reimport, add scan flags, fix transport updates, paused tempo, held-note resume and loop scheduling. | Two singers verify entrances across the meter changes. Ten consecutive loops at 75% and 100% have no missing first attack. The bar label matches throughout. |
| 2 · Personal practice, 4–6 days | Durable library, separate practice state, compact player, staff focus, starting pitch, named loops and private notes. | On phone and tablet, at least 75% of screen height is available for music in practice mode. A returning singer resumes in two taps. Restart and temporary job cleanup preserve music and settings. |
| 3 · Prepare once, 5–9 days | Part mapping, review queue, fast edit checkpoints, comparison, revisions and publishing. Explicit support matrix for repeats, shared staves and verses. | A second arrangement with two voices on one staff can be soloed correctly or is clearly marked unsupported. Stale saves are rejected. A published revision can be restored. |
| 4 · Choir pilot, 4–8 days | Private distribution, read-only singer access, setlists, download for offline practice, version updates and error reports. | Three to five singers across two sections practice for a week. Cold launch and play a downloaded piece in airplane mode, then reconnect and accept a correction. Verify on actual target tablets. |
| Later · Expand from evidence | Add richer lyric tools, accompaniment, audio export, advanced repeats or assisted review in the order requested by the pilot. | Record preparation minutes per piece, unassisted first-play success, wrong entrances reported and whether singers voluntarily return. |

### Implementation boundaries

- **Storage.** Keep temporary ImportJob separate from Piece, ScoreRevision, PracticeState and Setlist. Initially use the existing file store with atomic saves and serialized revision writes for a single host. Migrate selected completed jobs with an idempotent copy and verify patch counts and rendered output before retiring anything. Keep rehearsal preferences on the device for the first pilot.
- **Performance.** Separate the audio clock from React rendering. Only notify on meaningful changes. Rebuild score geometry after layout changes, keep the active staff visible during rotation, and measure full-score load, tap-to-sound and save latency on the oldest device. Target a subsecond warm edit on the reference machine after ten patches.
- **Distribution.** Start with a single preparer and local practice. For use away from home, publish approved assets through a private HTTPS service. Keep extraction and editor controls on the preparation host. Include access removal, local download removal, backups, restore drills and explicit permission to share each arrangement. Avoid requiring Docker or an API account on singers' devices.
- **Quality.** Run build, typecheck and tests in CI. Add a fake-clock transport suite and browser checks for touch, keyboard, focus, contrast, zoom, rotation and interruption recovery. Cover pickup numbering, mixed meter, repeated sections, ties into loops, multiple verses, missed staves and failed jobs. Test iPad mini 4/5 and OnePlus Pad Go directly before claiming support.

## Where OpenAI credits could help

**Budget for phases 0–4 can be zero API credits.** The most promising experiment is reducing the director's correction time. Run it only if manual review is still slow.

- Start with deterministic flags. Let the preparer opt in for a selected crop and its parsed bar summary. Ask for the visible meter, likely missing syllables, affected part, supporting evidence and an explicit uncertain result. Compare with adjacent bars. Show suggestions next to the original and let a person accept a validated patch. Never automatically publish changes.
- Test on a small hand-checked set of flagged and clean bars across several pieces. Compare manual review with assisted review on matched passages. Count false alarms, missed errors, time saved and cost per approved piece. A proposed go/no-go threshold is 25% less review time with no increase in missed errors.
- If the choir sings in several languages, trial director-reviewed pronunciation notes, literal translations and spoken diction guides for selected lyrics. Keep sung notes, rhythm, part isolation, cursor tracking and looping deterministic. Defer automated vocal grading and microphone collection.
- Make requests server-side only, disabled by default, with a preflight preview, a configurable spending ceiling, deduplication by revision and crop, and a manual fallback. Send only material approved for this use. No full-library uploads or singer recordings. Confirm current model suitability, data terms and pricing before enabling a paid pilot.

## Source map and verification limits

- [Parsing](../shared/src/musicxml/parser.ts), [merging](../shared/src/musicxml/merge.ts), [part naming](../shared/src/musicxml/normalize-parts.ts), [patch replay](../shared/src/musicxml/patcher.ts) and [timing](../shared/src/musicxml/scheduler.ts)
- [Session defaults](../frontend/src/App.tsx), [audio scheduling](../frontend/src/audio/choir-audio-engine.ts), [score tracking](../frontend/src/components/ScoreCanvas.tsx), [transport](../frontend/src/components/TransportBar.tsx) and [local import](../frontend/src/api/client.ts)
- [Retention](../backend/src/config.ts), [startup](../backend/src/app.ts), [storage](../backend/src/storage/job-store.ts), [score writes](../backend/src/routes/scores.ts), [uploads](../backend/src/routes/upload.ts), [queue](../backend/src/services/extraction-queue.ts), [extractor](../backend/src/extractors/audiveris-docker.ts) and [worker](../omr-worker/preprocess_and_omr.py)

The baseline passed 17 shared tests, three backend tests, typecheck and production build. Chrome checks used the four-bar sample, an isolated data directory and blocked external assets. The scan analysis used existing local output and visual checks of PDF pages 1–2. No fresh recognition run, full musical transcription, physical device trial, listening panel or paid API evaluation was performed.
