import { it, expect } from 'vitest'
import { parseMusicXml, splitStaff, buildPlaybackTimeline } from '../index.js'
it('makes two simultaneous lines independently mixable without shifting a later attack', () => {
  const note = (step: string, voice: number, d: number) =>
    '<note><pitch><step>' +
    step +
    '</step><octave>4</octave></pitch><duration>' +
    d +
    '</duration><voice>' +
    voice +
    '</voice></note>'
  const input =
    '<score-partwise><part-list><score-part id="SA"><part-name>Women</part-name></score-part></part-list><part id="SA"><measure number="1"><attributes><divisions>1</divisions></attributes>' +
    note('G', 1, 4) +
    '<backup><duration>4</duration></backup>' +
    note('C', 2, 2) +
    note('D', 2, 2) +
    '</measure></part></score-partwise>'
  const { score } = parseMusicXml(splitStaff(input, 'SA'))
  expect(score.parts).toHaveLength(2)
  expect(score.measures[0].durationQuarters).toBe(4)
  const { events } = buildPlaybackTimeline(score, { tempoScale: 1, countIn: false })
  expect(
    events
      .filter((e) => e.partId === score.parts[1].id)
      .map((e) => [e.startQuarter, e.soundingMidi])
  ).toEqual([
    [0, 60],
    [2, 62]
  ])
  expect(
    events.filter((e) => e.partId === score.parts[0].id).map((e) => e.soundingMidi)
  ).toEqual([67])
})
