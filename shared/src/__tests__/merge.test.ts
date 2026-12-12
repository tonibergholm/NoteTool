import { describe, expect, it } from 'vitest'
import { mergeMusicXmlDocuments, parseMusicXml } from '../index.js'

const makePartXml = (partCount: number, measureNums: number[], step = 'C'): string => {
  const partList = Array.from({ length: partCount }, (_, i) => {
    const id = `P${i + 1}`
    return `<score-part id="${id}"><part-name>Part ${i + 1}</part-name></score-part>`
  }).join('')

  const parts = Array.from({ length: partCount }, (_, i) => {
    const id = `P${i + 1}`
    const measures = measureNums
      .map(
        (num) => `
      <measure number="${num}">
        <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
      </measure>`
      )
      .join('')
    return `<part id="${id}">${measures}</part>`
  }).join('')

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>${partList}</part-list>
  ${parts}
</score-partwise>`
}

describe('sequential measure numbers & mergeMusicXmlDocuments', () => {
  it('assigns sequential 1..N measure numbers even when input XML duplicates a measure number', () => {
    const xmlWithDup = makePartXml(2, [1, 2, 2, 3])
    const { score } = parseMusicXml(xmlWithDup)

    expect(score.measures.map((m) => m.measureNumber)).toEqual([1, 2, 3, 4])
    expect(score.parts[0].notes.map((n) => n.measureNumber)).toEqual([1, 2, 3, 4])
  })

  it('merges multiple movement MusicXML documents sequentially and pads mismatched part counts', () => {
    const doc1 = makePartXml(3, [1, 2], 'C')
    const doc2 = makePartXml(2, [1, 2], 'G')

    const { xml, warnings } = mergeMusicXmlDocuments([doc1, doc2])
    expect(warnings.length).toBe(1)

    const { score } = parseMusicXml(xml)
    expect(score.parts).toHaveLength(3)
    expect(score.measures).toHaveLength(4)
    expect(score.measures.map((m) => m.measureNumber)).toEqual([1, 2, 3, 4])

    // Part 1 & Part 2 have C in bars 1-2 and G in bars 3-4
    expect(score.parts[0].notes.map((n) => n.pitch?.step)).toEqual(['C', 'C', 'G', 'G'])
    // Part 3 was padded with rests for bars 3-4
    expect(score.parts[2].notes[2].isRest).toBe(true)
    expect(score.parts[2].notes[3].isRest).toBe(true)
  })
})

it('retains a staff that enters only in a later movement', () => {
  const { xml, warnings } = mergeMusicXmlDocuments([
    makePartXml(1, [1]),
    makePartXml(2, [1], 'G')
  ])
  expect(warnings).toHaveLength(1)
  const { score } = parseMusicXml(xml)
  expect(score.parts[1].notes.map((n) => n.pitch?.step)).toEqual([undefined, 'G'])
})
