import { it, expect } from 'vitest'
import { barLabel, suggestBar, sections } from '../src/bar-labels'
function bar(measureNumber: number, printed: string, rehearsal?: string) {
  return {
    measureNumber,
    printed,
    rehearsal,
    startQuarter: 0,
    durationQuarters: 4,
    beats: 4,
    beatType: 4,
    tempoBpm: 120
  }
}
it('locates sections by position and displays the printed bar after a pickup', () => {
  const score = [bar(1, '0'), bar(2, '1', 'A'), bar(3, '2'), bar(4, '3', 'B')]
  expect(sections(score)).toEqual([
    { name: 'A', start: 2, end: 3 },
    { name: 'B', start: 4, end: 4 }
  ])
  expect(barLabel(score[1])).toBe('A · 1 (2)')
  expect(suggestBar(bar(1, '1'), score)).toBe(2)
  expect(suggestBar(bar(3, '2', 'B'), score)).toBe(4)
})
it('leaves repeated or removed bar labels unresolved', () => {
  const repeated = [bar(1, '1', 'A'), bar(2, '1', 'A')]
  expect(suggestBar(bar(1, '1', 'A'), repeated)).toBe(0)
  expect(suggestBar(bar(2, '2'), repeated)).toBe(0)
})
