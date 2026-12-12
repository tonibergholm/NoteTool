import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { extractMusicXmlFromBuffer, parseMusicXml } from '../index.js'

const jinglePath = path.resolve(
  process.cwd(),
  '../samples/jingle-bells-excerpt.musicxml'
)
const jingleXml = fs.readFileSync(jinglePath, 'utf8')

describe('parseMusicXml & mxl', () => {
  it('parses the 8-part SSAATTBB Jingle Bells fixture with mixed meters and tenor 8vb', () => {
    const { annotatedXml, score } = parseMusicXml(jingleXml)

    expect(score.title).toContain('Jingle Bells')
    expect(score.defaultTempoBpm).toBe(144)
    expect(score.parts).toHaveLength(8)
    expect(score.measures).toHaveLength(4)

    // Mixed meters: 4/4 (4q) + 4/4 (4q) + 7/8 (3.5q) + 4/4 (4q) = 15.5q
    expect(score.measures[0]).toMatchObject({
      measureNumber: 1,
      startQuarter: 0,
      durationQuarters: 4,
      beats: 4,
      beatType: 4,
      tempoBpm: 144
    })
    expect(score.measures[2]).toMatchObject({
      measureNumber: 3,
      startQuarter: 8,
      durationQuarters: 3.5,
      beats: 7,
      beatType: 8
    })
    expect(score.measures[3]).toMatchObject({
      measureNumber: 4,
      startQuarter: 11.5,
      durationQuarters: 4,
      beats: 4,
      beatType: 4
    })
    expect(score.totalQuarters).toBeCloseTo(15.5, 6)

    // Tenor 1 (P5) uses treble-8vb: written G4 (67) -> sounding G3 (55)
    const tenor1 = score.parts.find((p) => p.id === 'P5')!
    expect(tenor1.defaultClef).toBe('treble-8vb')
    expect(tenor1.clefOctaveChange).toBe(-1)
    expect(tenor1.notes[0].writtenMidi).toBe(67)
    expect(tenor1.notes[0].soundingMidi).toBe(55)

    // Bass 1 (P7) uses bass clef: B2 -> MIDI 47
    const bass1 = score.parts.find((p) => p.id === 'P7')!
    expect(bass1.defaultClef).toBe('bass')
    expect(bass1.notes[0].soundingMidi).toBe(47)

    // Stable deterministic IDs injected and preserved across re-parse
    expect(tenor1.notes[0].id).toMatch(/^nt-P5-m1-n1$/)
    const reparsed = parseMusicXml(annotatedXml)
    expect(reparsed.score.parts[4].notes[0].id).toBe(tenor1.notes[0].id)
  })

  it('handles chords, backup, forward, and grace notes accurately', () => {
    const polyXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><grace/><pitch><step>D</step><octave>4</octave></pitch><voice>1</voice><type>eighth</type></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><type>quarter</type></note>
      <backup><duration>2</duration></backup>
      <note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>half</type></note>
      <forward><duration>4</duration></forward>
    </measure>
  </part>
</score-partwise>`

    const { score } = parseMusicXml(polyXml)
    const notes = score.parts[0].notes
    expect(notes).toHaveLength(4)
    expect(notes[0].durationQuarters).toBe(0) // grace
    expect(notes[1].startQuarter).toBe(0) // C4
    expect(notes[2].isChord).toBe(true)
    expect(notes[2].startQuarter).toBe(0) // E4 chord overlaps C4
    expect(notes[3].voice).toBe('2')
    expect(notes[3].startQuarter).toBe(0) // G3 after backup(2)
  })

  it('extracts MusicXML from a compressed .mxl archive', async () => {
    const zip = new JSZip()
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>`
    )
    zip.file('score.musicxml', jingleXml)
    const buf = await zip.generateAsync({ type: 'uint8array' })

    const extracted = await extractMusicXmlFromBuffer(buf, 'test.mxl')
    const { score } = parseMusicXml(extracted)
    expect(score.parts).toHaveLength(8)
  })

  it('rejects score-timewise and non-MusicXML input cleanly', () => {
    expect(() => parseMusicXml('<score-timewise/>')).toThrow(/score-timewise/)
    expect(() => parseMusicXml('<html/>')).toThrow(/score-partwise/)
  })

  it('expands overfilled OMR measures to match actual note spans with zero barline overlap', () => {
    const overfilledXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>S1</part-name></score-part>
    <score-part id="P2"><part-name>A2</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>7</beats><beat-type>8</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>7</beats><beat-type>8</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
    <measure number="2">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`

    const { score } = parseMusicXml(overfilledXml)
    expect(score.measures[0].durationQuarters).toBe(4)
    expect(score.measures[1].startQuarter).toBe(4)
    expect(score.measures[1].durationQuarters).toBe(4)
    const p1Notes = score.parts[0].notes
    expect(p1Notes[1].startQuarter + p1Notes[1].durationQuarters).toBe(4)
    expect(p1Notes[2].startQuarter).toBe(4)
  })
})
