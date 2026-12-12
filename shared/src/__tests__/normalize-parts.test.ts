import { describe, expect, it } from 'vitest'
import {
  applyPatches,
  extractTempoFromAudiverisLogs,
  injectTempoIfMissing,
  normalizeChoirPartNames,
  parseMusicXml
} from '../index.js'

function buildScoreXml(
  parts: Array<{ id: string; name: string; clef: 'G' | 'F' }>
): string {
  const partList = parts
    .map(
      (p) =>
        `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`
    )
    .join('')
  const partBodies = parts
    .map(
      (p) => `
    <part id="${p.id}">
      <measure number="1">
        <attributes>
          <divisions>2</divisions>
          <time><beats>4</beats><beat-type>4</beat-type></time>
          <clef><sign>${p.clef}</sign><line>${p.clef === 'F' ? 4 : 2}</line></clef>
        </attributes>
        <note><pitch><step>C</step><octave>${p.clef === 'F' ? 3 : 4}</octave></pitch><duration>8</duration><voice>1</voice><type>whole</type></note>
      </measure>
    </part>`
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>${partList}</part-list>
  ${partBodies}
</score-partwise>`
}

describe('normalizeChoirPartNames & rename_part patch', () => {
  it('fixes Audiveris OCR typos and Voice fallbacks for 8-part SSAATTBB choir scores', () => {
    const garbled = buildScoreXml([
      { id: 'P1', name: 'SI', clef: 'G' },
      { id: 'P2', name: '82', clef: 'G' },
      { id: 'P3', name: 'Al', clef: 'G' },
      { id: 'P4', name: 'Voice', clef: 'G' },
      { id: 'P5', name: 'T1', clef: 'G' },
      { id: 'P6', name: 'Voice', clef: 'G' },
      { id: 'P7', name: 'B1', clef: 'F' },
      { id: 'P8', name: 'Voice', clef: 'F' }
    ])

    const { xml, changes } = normalizeChoirPartNames(garbled)
    expect(changes.length).toBe(8)

    const { score } = parseMusicXml(xml)
    expect(score.parts.map((p) => p.name)).toEqual([
      'Soprano 1',
      'Soprano 2',
      'Alto 1',
      'Alto 2',
      'Tenor 1',
      'Tenor 2',
      'Bass 1',
      'Bass 2'
    ])
    expect(score.parts.map((p) => p.abbreviation)).toEqual([
      'S1',
      'S2',
      'A1',
      'A2',
      'T1',
      'T2',
      'B1',
      'B2'
    ])
  })

  it('infers SATB names when a 4-part choir scan emits generic Voice labels', () => {
    const genericSatb = buildScoreXml([
      { id: 'P1', name: 'Voice', clef: 'G' },
      { id: 'P2', name: 'Voice', clef: 'G' },
      { id: 'P3', name: 'Voice', clef: 'G' },
      { id: 'P4', name: 'Voice', clef: 'F' }
    ])
    const { xml } = normalizeChoirPartNames(genericSatb)
    const { score } = parseMusicXml(xml)
    expect(score.parts.map((p) => p.name)).toEqual([
      'Soprano',
      'Alto',
      'Tenor',
      'Bass'
    ])
  })

  it('leaves non-choral instrument names untouched', () => {
    const quartet = buildScoreXml([
      { id: 'P1', name: 'Violin 1', clef: 'G' },
      { id: 'P2', name: 'Violin 2', clef: 'G' },
      { id: 'P3', name: 'Viola', clef: 'G' },
      { id: 'P4', name: 'Cello', clef: 'F' }
    ])
    const { changes, xml } = normalizeChoirPartNames(quartet)
    expect(changes).toHaveLength(0)
    expect(xml).toBe(quartet)
  })

  it('supports manual rename_part EditPatch cleanly', () => {
    const raw = buildScoreXml([
      { id: 'P1', name: 'Voice', clef: 'G' }
    ])
    const { annotatedXml } = parseMusicXml(raw)
    const res = applyPatches(annotatedXml, [
      {
        id: 'p-rename',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'rename_part',
        partId: 'P1',
        name: 'Descant',
        abbreviation: 'Desc.'
      }
    ])
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.score.parts[0].name).toBe('Descant')
    expect(res.score.parts[0].abbreviation).toBe('Desc.')
  })

  it('extracts tempo from Audiveris logs and supports set_tempo patch', () => {
    const bpm = extractTempoFromAudiverisLogs([
      '[audiveris] WARN MetronomeInter 701 | No beat unit in metronome line "Fast and very lively ( = 168)"',
      '[audiveris] WARN PartwiseBuilder 1614 | Error visiting MetronomeInter bpm1:168'
    ])
    expect(bpm).toBe(168)

    const raw = buildScoreXml([{ id: 'P1', name: 'Soprano 1', clef: 'G' }])
    const injected = injectTempoIfMissing(raw, 168)
    expect(injected.injected).toBe(true)
    const parsed = parseMusicXml(injected.xml)
    expect(parsed.score.defaultTempoBpm).toBe(168)

    // Already has tempo -> injectTempoIfMissing should not overwrite
    const second = injectTempoIfMissing(injected.xml, 96)
    expect(second.injected).toBe(false)

    // Manual set_tempo EditPatch overrides cleanly
    const patched = applyPatches(parsed.annotatedXml, [
      {
        id: 'p-tempo',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'set_tempo',
        tempoBpm: 152
      }
    ])
    expect(patched.ok).toBe(true)
    if (!patched.ok) return
    expect(patched.score.defaultTempoBpm).toBe(152)
    expect(patched.score.measures[0].tempoBpm).toBe(152)
  })
})
