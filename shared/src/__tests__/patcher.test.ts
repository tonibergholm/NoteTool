import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { applyPatches, parseMusicXml, type EditPatch } from '../index.js'

const jingleXml = fs.readFileSync(
  path.resolve(process.cwd(), '../samples/jingle-bells-excerpt.musicxml'),
  'utf8'
)

describe('applyPatches', () => {
  it('updates pitch across tied chain and updates lyrics without corrupting unrelated parts', () => {
    const { annotatedXml, score } = parseMusicXml(jingleXml)
    const p1 = score.parts.find((p) => p.id === 'P1')!
    const tiedStartNote = p1.notes.find((n) => n.measureNumber === 2 && n.tieStart)!
    const tiedStopNote = p1.notes.find((n) => n.measureNumber === 3 && n.tieStop)!

    const patches: EditPatch[] = [
      {
        id: 'patch-1',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'update_pitch',
        noteId: tiedStartNote.id,
        step: 'E',
        alter: 0,
        octave: 5,
        accidental: 'none'
      },
      {
        id: 'patch-2',
        createdAt: '2026-12-10T00:00:01Z',
        type: 'update_lyric',
        noteId: p1.notes[0].id,
        text: 'Ding'
      }
    ]

    const result = applyPatches(annotatedXml, patches)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const updatedP1 = result.score.parts.find((p) => p.id === 'P1')!
    const updatedStart = updatedP1.notes.find((n) => n.id === tiedStartNote.id)!
    const updatedStop = updatedP1.notes.find((n) => n.id === tiedStopNote.id)!
    expect(updatedStart.pitch?.step).toBe('E')
    expect(updatedStart.soundingMidi).toBe(76)
    expect(updatedStop.pitch?.step).toBe('E')
    expect(updatedStop.soundingMidi).toBe(76)
    expect(updatedP1.notes[0].lyric).toBe('Ding')

    // Other parts untouched (e.g., Tenor 1 treble-8vb still intact)
    const updatedT1 = result.score.parts.find((p) => p.id === 'P5')!
    expect(updatedT1.defaultClef).toBe('treble-8vb')
    expect(updatedT1.notes[0].soundingMidi).toBe(55)
  })

  it('transactionally shortens a note with a compensating rest and rejects measure-overflowing duration edits', () => {
    const { annotatedXml, score } = parseMusicXml(jingleXml)
    const p4 = score.parts.find((p) => p.id === 'P4')! // A2
    const targetNote = p4.notes.find((n) => n.measureNumber === 2)! // quarter note

    // Valid shrink: quarter -> eighth inserts an eighth rest so bar remains 4 beats
    const shrinkRes = applyPatches(annotatedXml, [
      {
        id: 'p-shrink',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'update_duration',
        noteId: targetNote.id,
        noteType: 'eighth',
        dots: 0
      }
    ])
    expect(shrinkRes.ok).toBe(true)
    if (shrinkRes.ok) {
      const m2Notes = shrinkRes.score.parts
        .find((p) => p.id === 'P4')!
        .notes.filter((n) => n.measureNumber === 2)
      const totalQ = m2Notes.reduce((sum, n) => sum + n.durationQuarters, 0)
      expect(totalQ).toBeCloseTo(4, 5)
      expect(m2Notes.some((n) => n.isRest && n.durationQuarters === 0.5)).toBe(true)
    }

    // Invalid expand: expanding quarter -> half in an already-full 4/4 bar must be rejected
    const overflowRes = applyPatches(annotatedXml, [
      {
        id: 'p-overflow',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'update_duration',
        noteId: targetNote.id,
        noteType: 'half',
        dots: 0
      }
    ])
    expect(overflowRes.ok).toBe(false)
    if (!overflowRes.ok) {
      expect(overflowRes.failedPatchId).toBe('p-overflow')
      expect(overflowRes.error).toContain('exceeds measure length')
    }
  })

  it('reassigns a note into a matching rest slot in another part', () => {
    const twoPartXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><rest/><duration>4</duration><voice>1</voice><type>half</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>half</type></note>
    </measure>
  </part>
</score-partwise>`

    const { annotatedXml, score } = parseMusicXml(twoPartXml)
    const sNote = score.parts[0].notes[0]
    const res = applyPatches(annotatedXml, [
      {
        id: 'p-move',
        createdAt: '2026-12-10T00:00:00Z',
        type: 'reassign_part',
        noteId: sNote.id,
        targetPartId: 'P2'
      }
    ])
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.score.parts[0].notes[0].isRest).toBe(true)
    expect(res.score.parts[1].notes[0].isRest).toBe(false)
    expect(res.score.parts[1].notes[0].pitch?.step).toBe('C')
  })
})
