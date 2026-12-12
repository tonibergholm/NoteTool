import { it, expect } from 'vitest'
import { expandRepeats, parseMusicXml } from '../index.js'
const score =
  '<score-partwise><part-list><score-part id="A"><part-name>Alto</part-name></score-part></part-list><part id="A">' +
  [
    '<repeat direction="forward"/>',
    '',
    '<ending number="1" type="start"/><repeat direction="backward"/>',
    '<ending number="2" type="start"/>'
  ]
    .map(
      (m, i) =>
        '<measure number="' +
        i +
        '"><barline>' +
        m +
        '</barline><note><rest/><duration>4</duration></note></measure>'
    )
    .join('') +
  '</part></score-partwise>'
it('expands two endings while retaining the printed labels and unique note IDs', () => {
  const linear = expandRepeats(score)
  const { score: s } = parseMusicXml(linear)
  expect(s.measures.map((m) => m.printed)).toEqual(['0', '1', '2', '0', '1', '3'])
  expect(new Set(s.parts[0].notes.map((n) => n.id)).size).toBe(6)
  expect(linear).not.toContain('<repeat')
  expect(() => expandRepeats(score.replace('backward', 'forward'))).toThrow()
})
