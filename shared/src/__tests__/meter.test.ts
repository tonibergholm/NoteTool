import { it, expect } from 'vitest'
import {
  parseMusicXml,
  applyPatches,
  buildPlaybackTimeline,
  type MeterPatch
} from '../index.js'
const xml =
  '<score-partwise><part-list><score-part id="A"><part-name>Alto</part-name></score-part></part-list><part id="A"><measure number="0"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><direction-type><rehearsal>A</rehearsal></direction-type></direction><note><pitch><step>A</step><octave>4</octave></pitch><duration>7</duration><lyric number="1"><text>Sing</text></lyric><lyric number="2"><text>Ring</text></lyric></note></measure></part></score-partwise>'
const patch: MeterPatch = {
  type: 'set_meter',
  bar: 1,
  groups: [3, 2, 2],
  denominator: 8,
  id: 'meter',
  createdAt: 'today'
}
it('retains printed pickup numbers, rehearsal letters and numbered verses', () => {
  const { score } = parseMusicXml(xml)
  expect(score.measures[0]).toMatchObject({ printed: '0', rehearsal: 'A', measureNumber: 1 })
  expect(score.parts[0].notes[0].verses?.map((v) => v.text)).toEqual(['Sing', 'Ring'])
})
it('uses the corrected grouping in the count-in and metronome', () => {
  const result = applyPatches(xml, [patch])
  if (!result.ok) throw Error(result.error)
  expect(result.score.measures[0]).toMatchObject({ beats: 7, beatType: 8 })
  const t = buildPlaybackTimeline(result.score, { countIn: true, tempoScale: 1 })
  for (const clicks of [t.countInClicks, t.metronomeClicks])
    expect(clicks.filter((c) => c.accent).map((c) => c.beatIndex)).toEqual([1, 4, 6])
  expect(applyPatches(xml, [{ ...patch, groups: [0] }]).ok).toBe(false)
})
