import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseMusicXml } from '@notetool/shared'
import {
  entrance,
  rememberSection,
  preferredSection,
  lastPiece,
  readPractice,
  savePractice,
  type Practice
} from '../src/practice'

const { score } = parseMusicXml(`<score-partwise>
  <part-list><score-part id="A2"><part-name>Alto 2</part-name></score-part></part-list>
  <part id="A2">
    <measure number="1"><attributes><divisions>1</divisions></attributes>
      <note><rest/><duration>4</duration></note>
    </measure>
    <measure number="2"><note><pitch><step>C</step><octave>4</octave></pitch>
      <duration>4</duration></note></measure>
  </part></score-partwise>`)
const saved: Practice = {
  myPartId: 'A2',
  partMix: { A2: { gain: 1.1, muted: false, solo: true, octaveShift: -1 } },
  bar: 2,
  startMeasure: 1,
  endMeasure: 2,
  tempoScale: 0.75,
  focus: true,
  zoom: 1.1,
  loopEnabled: true,
  countInEnabled: true,
  metronomeEnabled: false,
  soundMode: 'focus-piano',
  passages: [{ name: 'Opening', start: 1, end: 2, speed: 0.75 }]
}

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps independent practice state for pieces with identical part ids', () => {
  savePractice('first', saved)
  savePractice('second', { ...saved, bar: 1, focus: false, passages: [] })
  expect(lastPiece()).toBe('second')
  expect(readPractice('first', score)).toEqual(saved)
  expect(readPractice('second', score)).toMatchObject({ bar: 1, focus: false, passages: [] })
})

it('rejects invalid ranges and changed voice assignments', () => {
  savePractice('piece', { ...saved, bar: 3 })
  expect(readPractice('piece', score)).toBeNull()
  savePractice('piece', { ...saved, myPartId: 'S2' })
  expect(readPractice('piece', score)).toBeNull()
})

it('skips leading rests and respects the last bar for a pitch cue', () => {
  expect(entrance(score, 'A2', 1, 1)).toBeUndefined()
  expect(entrance(score, 'A2', 1, 2)).toMatchObject({ measureNumber: 2, soundingMidi: 60 })
})

it('still allows practice if browser storage is disabled', () => {
  vi.stubGlobal('localStorage', undefined)
  expect(savePractice('first', saved)).toBe(false)
  expect(lastPiece()).toBeNull()
  expect(readPractice('first', score)).toBeNull()
})

it('keeps bar notes local to the piece and ignores malformed notes', () => {
  savePractice('draft', { ...saved, notes: { 'A2:2': 'Breathe' } })
  savePractice('copy', saved)
  expect(readPractice('draft', score)?.notes?.['A2:2']).toBe('Breathe')
  expect(readPractice('copy', score)?.notes).toBeUndefined()
  savePractice('draft', { ...saved, notes: JSON.parse('{"A2:2":false}') })
  expect(readPractice('draft', score)?.notes).toEqual({})
})

it('matches a section across files without guessing about merged or divided voices', () => {
  rememberSection('Alto 2')
  expect(preferredSection(score)?.id).toBe('A2')
  expect(preferredSection({ ...score, parts: [{ ...score.parts[0], id: 'P8' }] })?.id).toBe(
    'P8'
  )
  expect(
    preferredSection({ ...score, parts: [{ ...score.parts[0], name: 'Alto' }] })?.id
  ).toBeNull()
  expect(
    preferredSection({ ...score, parts: [...score.parts, ...score.parts] })?.id
  ).toBeNull()
})
