# Preparing a reliable edition

| Material | Playback | Director check |
| --- | --- | --- |
| Separate SATB or divided parts | Each MusicXML part has a mixer channel. Tenor octave clefs affect sounding pitch. | Listen to the first entrance for every section. Review suggests unusual ranges or jumps in named SATB parts. Confirm the clef before shifting an octave. |
| Numbered voices on one staff | The original channel plays them together. Prepare can split two to eight explicitly numbered voices into a new draft. | Compare entrances, rests, ties and words after splitting. Unnumbered chords and multiple staves per part need a notation editor. |
| Common repeats | The original follows written order. Prepare can expand simple repeats and paired first and second endings into a linear draft. | Confirm the count, key, tempo and bar order. Expand nested repeats, jumps, codas and measure repeats externally. |
| Mixed meters and pickups | Printed bar labels and playback indices can differ. The metronome follows meter and beat grouping. | A short bar can be intentional. Check flagged spans with the paper score before changing meter. |
| More than one verse | Lyrics offers a verse selector when verses are present. | Scans may omit syllables or mix verses. The selector changes displayed words and does not create repeat passes. |
| Scans with highlights | Warm highlighter removal is optional. Rotate photos and select the language before scanning. | Check noteheads, accidentals and ties. Upload or select the original again for comparison. Slurs, dynamics and page layout can differ. |

For a structural change, download MusicXML from the song menu, repair the score in a notation editor, then compare and import the revision as a draft. Publish only after listening. A new edition from the same draft displays an update notice. For an imported replacement, select the earlier edition in **Update an existing song** when preparing the new draft. By default, separate imports stay separate even if their titles match. Open the new edition from the old one to review personal loops. The app suggests unique rehearsal marks and printed bar numbers. Repeated or missing numbers need manual selection. Confirm each range to copy it. Notes remain with their original edition. Keep the prior edition available until singers have switched. Archiving hides it from online lists. Restore it from Archive to roll back.

## Local score check

Build shared first. Use an absolute MusicXML path to exercise the scheduler with your own music. No score or recording is uploaded by this test.

```sh
CHOIR_TEST_SCORE=/path/to/score.musicxml CHOIR_TEST_FROM=4 CHOIR_TEST_THROUGH=8 npm test -w frontend -- private-score
```

Omit both bar variables to exercise the whole piece. The test expects zero review flags. It compares scheduled attacks against the parsed timeline at two speeds using a simulated audio clock. It cannot establish that the transcription agrees with the printed source or that device speakers reproduced it correctly.
