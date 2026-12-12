import { expect, it } from 'vitest'
import { parseMusicXml, reviewBars } from '../index.js'

it('distinguishes a correct 7/8 bar, conflicting spans, and a short pickup', () => {
  const part = (id: string, duration: number) => `<part id="${id}">
    <measure number="1"><attributes><divisions>2</divisions>
      <time><beats>7</beats><beat-type>8</beat-type></time></attributes>
      <note><rest/><duration>7</duration></note></measure>
    <measure number="2"><note><rest/><duration>${duration}</duration></note></measure>
    <measure number="3"><note><rest/><duration>1</duration></note></measure>
    </part>`
  const { score } = parseMusicXml(`<score-partwise><part-list>
    <score-part id="P1"><part-name>A1</part-name></score-part>
    <score-part id="P2"><part-name>A2</part-name></score-part>
    </part-list>${part('P1', 8)}${part('P2', 10)}</score-partwise>`)
  expect(reviewBars(score)).toMatchObject([
    {
      measure: { measureNumber: 2 },
      expected: 3.5,
      spans: [
        { part: 'A1', quarters: 4 },
        { part: 'A2', quarters: 5 }
      ]
    },
    { measure: { measureNumber: 3, durationQuarters: 0.5 } }
  ])
})

it('keeps bars beyond the first staff and flags absent and short voices', () => {
  const bar = (n: number, d: number) =>
    '<measure number="' +
    n +
    '"><attributes><divisions>1</divisions></attributes><note><rest/><duration>' +
    d +
    '</duration></note></measure>'
  const { score } = parseMusicXml(
    '<score-partwise><part-list><score-part id="A"><part-name>Alto</part-name></score-part><score-part id="B"><part-name>Bass</part-name></score-part></part-list><part id="A">' +
      bar(1, 2) +
      '</part><part id="B">' +
      bar(1, 4) +
      bar(2, 4) +
      '</part></score-partwise>'
  )
  expect(score.parts[1].notes[1].startQuarter).toBe(4)
  expect(reviewBars(score).map((r) => r.spans[0].quarters)).toEqual([2, 0])
})

it('flags unlikely singing octaves and large leaps even in rhythmically complete bars', () => {
  const part = (name: string, clef: string, octaves: number[]) =>
    parseMusicXml(
      '<score-partwise><part-list><score-part id="V"><part-name>' +
        name +
        '</part-name></score-part></part-list><part id="V">' +
        octaves
          .map(
            (octave, i) =>
              '<measure number="' +
              (i + 1) +
              '"><attributes><divisions>1</divisions>' +
              clef +
              '</attributes><note><pitch><step>E</step><octave>' +
              octave +
              '</octave></pitch><duration>4</duration></note></measure>'
          )
          .join('') +
        '</part></score-partwise>'
    ).score
  expect(reviewBars(part('Alto 2', '', [4, 2]))[0].pitchWarnings[0]).toContain('E2')
  expect(reviewBars(part('Alto', '', [3, 5]))[0].pitchWarnings[0]).toContain('large leap')
  expect(
    reviewBars(
      part(
        'Tenor',
        '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>',
        [5]
      )
    )
  ).toEqual([])
  expect(reviewBars(part('Piano', '', [2, 6]))).toEqual([])
})
