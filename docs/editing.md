# Manual Correction & Editing UX

## Overview

Choir Noter supports two complementary ways to fix OMR recognition errors:
1. **In-App Edit Mode** for quick fixes directly on the tablet or desktop (wrong pitch/accidental, octave error, duration/rhythm tweak, wrong lyric syllable, or note assigned to the wrong voice part).
2. **MuseScore Studio Round-Trip** (`Export MusicXML` → edit in MuseScore Studio → `Open MusicXML/.mxl`) for heavy multi-bar structural cleanup.

## Interaction Model

1. **Practice / View Mode (Default)**
   - Score is rendered by OSMD.
   - Tapping any measure seeks the playback cursor to that bar.
   - Per-part **Octave Shift (`-1 / 0 / +1`)** in the Voice Mixer fixes misread tenor clefs (`G8vb`) instantly during playback without even modifying XML.

2. **Edit Mode Toggle**
   - Toggling **Edit Mode** switches taps from "seek measure" to "select note" (with a 24px nearest-note touch radius for comfortable iPad tapping).
   - Selected notes open the **Edit Inspector** (bottom sheet on mobile/tablet, side card on desktop).

## Note Editing Inspector (`EditPatch`)

Every edit creates an immutable `EditPatch` applied deterministically onto `base.musicxml`:
- **`update_pitch`**: Shift semitones (`↓` / `↑`), octave (`-8va` / `+8va`), or accidental (`♭` / `♮` / `♯`). Automatically updates tied continuations when safe.
- **`update_duration`**: Select Whole / Half / Quarter / Eighth / 16th + Dotted toggle. **Transactional:** validates measure capacity in the active voice (adjusting an adjacent rest if applicable) or rejects with an inline error without corrupting the score.
- **`update_lyric`**: Update or clear syllable text.
- **`reassign_part`**: Move a note to another part's matching beat rest in the same measure.

## Undo & Replay
- **Undo Last Edit** pops the latest patch and re-projects `NormalizedScore` + re-renders OSMD cleanly.
- Every edit is immediately audible on the next playback.
