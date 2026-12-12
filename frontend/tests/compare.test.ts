import { it, expect } from 'vitest'
import { parseMusicXml } from '@notetool/shared'
import { compareScores } from '../src/compare'

function chord(first: number, second: number) {
  const note = (octave: number, lead = false) =>
    '<note>' +
    (lead ? '' : '<chord/>') +
    '<pitch><step>D</step><octave>' +
    octave +
    '</octave></pitch><duration>4</duration><voice>1</voice>' +
    (lead ? '<lyric><text>la</text></lyric>' : '') +
    '</note>'
  return parseMusicXml(
    '<score-partwise><part-list><score-part id="B"><part-name>Bass</part-name></score-part></part-list><part id="B"><measure number="1"><attributes><divisions>1</divisions></attributes>' +
      note(first, true) +
      note(second) +
      '</measure></part></score-partwise>'
  ).score
}
it('accepts reordered chord tones with a common lyric on the same beat', () => {
  expect(compareScores(chord(2, 3), chord(3, 2))).toEqual({})
})
it('reports pitch, timing and word changes separately', () => {
  const next = chord(2, 4)
  next.parts[0].notes[0].verses![0].text = 'oh'
  next.measures[0].tempoBpm += 10
  expect(compareScores(chord(2, 3), next)).toEqual({
    'Notes, rests or ties': [1],
    Lyrics: [1],
    Tempo: [1]
  })
})
