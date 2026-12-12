import type { Element as XmlElement } from '@xmldom/xmldom'
import type {
  ClefKind,
  MeasureTiming,
  NormalizedNote,
  NormalizedPart,
  NormalizedScore,
  Pitch
} from '../types/score.js'
import {
  computeWrittenMidi,
  getChildElements,
  getChildNumber,
  getChildText,
  getFirstChildElement,
  isPitchStep,
  parseXmlDom,
  serializeXmlDom
} from './xml-helpers.js'

interface PartMeta {
  id: string
  name: string
  abbreviation?: string
}

interface ClefInfo {
  kind: ClefKind
  octaveChange: number
}

export interface ParsedMusicXmlResult {
  annotatedXml: string
  score: NormalizedScore
}

function parseClefElement(clefEl: XmlElement): ClefInfo {
  const sign = (getChildText(clefEl, 'sign') ?? 'G').toUpperCase()
  const octaveChange = getChildNumber(clefEl, 'clef-octave-change') ?? 0

  if (sign === 'F') {
    return { kind: 'bass', octaveChange }
  }
  if (sign === 'C') {
    return { kind: 'alto', octaveChange }
  }
  if (octaveChange < 0) {
    return { kind: 'treble-8vb', octaveChange }
  }
  return { kind: 'treble', octaveChange }
}

function extractTempoFromDirection(dirEl: XmlElement): number | undefined {
  const soundEl = getFirstChildElement(dirEl, 'sound')
  if (soundEl) {
    const attr = soundEl.getAttribute('tempo')
    if (attr) {
      const val = Number(attr)
      if (Number.isFinite(val) && val > 0) {
        return val
      }
    }
  }

  const dirTypes = getChildElements(dirEl, 'direction-type')
  for (let i = 0; i < dirTypes.length; i += 1) {
    const metronome = getFirstChildElement(dirTypes[i], 'metronome')
    if (metronome) {
      const perMin = getChildNumber(metronome, 'per-minute')
      if (perMin && perMin > 0) {
        const beatUnit = getChildText(metronome, 'beat-unit') ?? 'quarter'
        const hasDot = getFirstChildElement(metronome, 'beat-unit-dot') !== null
        let multiplier = 1
        if (beatUnit === 'half') multiplier = 2
        else if (beatUnit === 'eighth') multiplier = 0.5
        else if (beatUnit === 'whole') multiplier = 4
        if (hasDot) multiplier *= 1.5
        return Math.round(perMin * multiplier)
      }
    }
  }

  return undefined
}

function readTieFlags(noteEl: XmlElement): { tieStart: boolean; tieStop: boolean } {
  let tieStart = false
  let tieStop = false

  const tieEls = getChildElements(noteEl, 'tie')
  for (let i = 0; i < tieEls.length; i += 1) {
    const t = tieEls[i].getAttribute('type')
    if (t === 'start') tieStart = true
    if (t === 'stop') tieStop = true
  }

  const notationsEl = getFirstChildElement(noteEl, 'notations')
  if (notationsEl) {
    const tiedEls = getChildElements(notationsEl, 'tied')
    for (let i = 0; i < tiedEls.length; i += 1) {
      const t = tiedEls[i].getAttribute('type')
      if (t === 'start') tieStart = true
      if (t === 'stop') tieStop = true
    }
  }

  return { tieStart, tieStop }
}

function readLyric(lyricEl: XmlElement): { text?: string; syllabic?: string } {
  const textEls = getChildElements(lyricEl, 'text')
  const parts: string[] = []
  for (let i = 0; i < textEls.length; i += 1) {
    const t = (textEls[i].textContent ?? '').trim()
    if (t.length > 0) parts.push(t)
  }
  const syllabic = getChildText(lyricEl, 'syllabic')
  const joined = parts.join('')
  return joined.length > 0 ? { text: joined, syllabic } : {}
}

export function parseMusicXml(rawXml: string): ParsedMusicXmlResult {
  const doc = parseXmlDom(rawXml)
  const root = doc.documentElement!

  const workEl = getFirstChildElement(root, 'work')
  const workTitle = workEl ? getChildText(workEl, 'work-title') : undefined
  const movementTitle = getChildText(root, 'movement-title')
  const title = workTitle ?? movementTitle ?? 'Untitled Score'

  let composer: string | undefined
  const identEl = getFirstChildElement(root, 'identification')
  if (identEl) {
    const creators = getChildElements(identEl, 'creator')
    for (let i = 0; i < creators.length; i += 1) {
      const c = creators[i]
      if (c.getAttribute('type') === 'composer' || !composer) {
        const text = (c.textContent ?? '').trim()
        if (text) composer = text
      }
    }
  }

  const partMetaMap = new Map<string, PartMeta>()
  const partOrder: string[] = []
  const partListEl = getFirstChildElement(root, 'part-list')
  if (partListEl) {
    const scoreParts = getChildElements(partListEl, 'score-part')
    for (let i = 0; i < scoreParts.length; i += 1) {
      const sp = scoreParts[i]
      const id = (sp.getAttribute('id') ?? '').trim() || `P${i + 1}`
      const name = getChildText(sp, 'part-name') ?? `Part ${i + 1}`
      const abbreviation = getChildText(sp, 'part-abbreviation')
      partMetaMap.set(id, { id, name, abbreviation })
      partOrder.push(id)
    }
  }

  const partElements = getChildElements(root, 'part')
  if (partElements.length === 0) {
    throw new Error('MusicXML document contains no <part> elements.')
  }

  // First pass: determine canonical measure sequence (beats, beatType, tempo) across parts
  const measureMetaByIndex: Array<{
    measureNumber: number
    beats: number
    beatType: number
    tempoBpm?: number
  }> = []

  const firstPartMeasures = getChildElements(partElements[0], 'measure')
  // An incomplete top line must never send another part's final measures back to beat zero.
  for (const p of partElements.slice(1)) {
    const measures = getChildElements(p, 'measure')
    for (let i = firstPartMeasures.length; i < measures.length; i++)
      firstPartMeasures.push(measures[i])
  }
  let globalBeats = 4
  let grouping: number[] | undefined
  const groups: (number[] | undefined)[] = []
  let globalBeatType = 4
  let globalTempo: number | undefined

  for (let mIdx = 0; mIdx < firstPartMeasures.length; mIdx += 1) {
    const mEl = firstPartMeasures[mIdx]
    const measureNumber = mIdx + 1

    const children = mEl.childNodes
    for (let cIdx = 0; children && cIdx < children.length; cIdx += 1) {
      const child = children.item(cIdx)
      if (!child || child.nodeType !== 1) continue
      const el = child as XmlElement
      if (el.tagName === 'attributes') {
        const timeEl = getFirstChildElement(el, 'time')
        if (timeEl) {
          const segments = (getChildText(timeEl, 'beats') || '').split('+').map(Number)
          const b = segments.reduce((n, k) => n + k, 0)
          const bt = getChildNumber(timeEl, 'beat-type')
          if (b && bt && b > 0 && bt > 0) {
            grouping = segments.length > 1 ? segments : undefined
            globalBeats = b
            globalBeatType = bt
          }
        }
      } else if (el.tagName === 'direction') {
        const dirTempo = extractTempoFromDirection(el)
        if (dirTempo) {
          globalTempo = dirTempo
        }
      } else if (el.tagName === 'sound') {
        const attr = el.getAttribute('tempo')
        if (attr) {
          const val = Number(attr)
          if (Number.isFinite(val) && val > 0) {
            globalTempo = val
          }
        }
      }
    }

    groups.push(grouping)
    measureMetaByIndex.push({
      measureNumber,
      beats: globalBeats,
      beatType: globalBeatType,
      tempoBpm: globalTempo
    })
  }

  // Also scan any remaining parts for tempo hints if Part 1 didn't declare them
  for (let pIdx = 1; pIdx < partElements.length; pIdx += 1) {
    const measures = getChildElements(partElements[pIdx], 'measure')
    for (let mIdx = 0; mIdx < measures.length && mIdx < measureMetaByIndex.length; mIdx += 1) {
      const mEl = measures[mIdx]
      const dirs = getChildElements(mEl, 'direction')
      for (let dIdx = 0; dIdx < dirs.length; dIdx += 1) {
        const t = extractTempoFromDirection(dirs[dIdx])
        if (t && !measureMetaByIndex[mIdx].tempoBpm) {
          measureMetaByIndex[mIdx].tempoBpm = t
        }
      }
    }
  }

  // Measure actual written note span per measure across all parts so overfilled/underfilled
  // OMR bars and pickup measures match OSMD's SourceMeasure.Duration and never overlap barlines.
  const maxActualSpanByMeasure = new Array<number>(measureMetaByIndex.length).fill(0)
  for (let pIdx = 0; pIdx < partElements.length; pIdx += 1) {
    let divisions = 1
    const partMeasures = getChildElements(partElements[pIdx], 'measure')
    for (
      let mIdx = 0;
      mIdx < partMeasures.length && mIdx < measureMetaByIndex.length;
      mIdx += 1
    ) {
      const mEl = partMeasures[mIdx]
      let cursorXml = 0
      let maxCursorXml = 0
      const children = mEl.childNodes
      for (let cIdx = 0; children && cIdx < children.length; cIdx += 1) {
        const child = children.item(cIdx)
        if (!child || child.nodeType !== 1) continue
        const el = child as XmlElement
        if (el.tagName === 'attributes') {
          const divVal = getChildNumber(el, 'divisions')
          if (divVal && divVal > 0) divisions = divVal
        } else if (el.tagName === 'backup') {
          cursorXml = Math.max(0, cursorXml - (getChildNumber(el, 'duration') ?? 0))
        } else if (el.tagName === 'forward') {
          cursorXml += getChildNumber(el, 'duration') ?? 0
          if (cursorXml > maxCursorXml) maxCursorXml = cursorXml
        } else if (el.tagName === 'note') {
          const isGrace = getFirstChildElement(el, 'grace') !== null
          const isChord = getFirstChildElement(el, 'chord') !== null
          if (!isGrace && !isChord) {
            cursorXml += getChildNumber(el, 'duration') ?? 0
            if (cursorXml > maxCursorXml) maxCursorXml = cursorXml
          }
        }
      }
      const spanQuarters = divisions > 0 ? maxCursorXml / divisions : 0
      if (spanQuarters > maxActualSpanByMeasure[mIdx]) {
        maxActualSpanByMeasure[mIdx] = spanQuarters
      }
    }
  }

  let runningTempo = measureMetaByIndex.find((m) => m.tempoBpm !== undefined)?.tempoBpm ?? 120
  const defaultTempoBpm = runningTempo
  const measureTimings: MeasureTiming[] = []
  let runningQuarter = 0

  for (let mIdx = 0; mIdx < measureMetaByIndex.length; mIdx += 1) {
    const meta = measureMetaByIndex[mIdx]
    if (meta.tempoBpm !== undefined) {
      runningTempo = meta.tempoBpm
    }
    const declaredQuarters = meta.beats * (4 / meta.beatType)
    const actualSpan = maxActualSpanByMeasure[mIdx]
    const durationQuarters = actualSpan > 1e-6 ? actualSpan : declaredQuarters
    measureTimings.push({
      printed: firstPartMeasures[mIdx].getAttribute('number') || String(meta.measureNumber),
      rehearsal:
        firstPartMeasures[mIdx]
          .getElementsByTagName('rehearsal')
          .item(0)
          ?.textContent?.trim() || undefined,
      grouping: groups[mIdx],
      measureNumber: meta.measureNumber,
      startQuarter: runningQuarter,
      durationQuarters,
      beats: meta.beats,
      beatType: meta.beatType,
      tempoBpm: runningTempo
    })
    runningQuarter += durationQuarters
  }

  const totalQuarters = runningQuarter
  const usedNoteIds = new Set<string>()
  const parsedPartsMap = new Map<string, NormalizedPart>()
  let totalNoteCount = 0
  let totalLyricCount = 0

  for (let pIdx = 0; pIdx < partElements.length; pIdx += 1) {
    const partEl = partElements[pIdx]
    const partId = (partEl.getAttribute('id') ?? '').trim() || `P${pIdx + 1}`
    const partMeta = partMetaMap.get(partId) ?? {
      id: partId,
      name: `Part ${pIdx + 1}`
    }

    let divisions = 1
    let transposeOctave = 0
    const clefByStaff = new Map<number, ClefInfo>()
    clefByStaff.set(1, { kind: 'treble', octaveChange: 0 })
    let initialClef: ClefInfo | undefined

    const notes: NormalizedNote[] = []
    let partPitchedCount = 0
    const measureElements = getChildElements(partEl, 'measure')

    for (let mIdx = 0; mIdx < measureElements.length; mIdx += 1) {
      const mEl = measureElements[mIdx]
      const timing = measureTimings[mIdx]
      const measureNumber = timing?.measureNumber ?? mIdx + 1
      const measureStartQuarter = timing?.startQuarter ?? 0

      let cursorXml = 0
      let noteSeq = 0
      const lastNonChordStartXmlByVoice: Record<string, number> = {}

      const children = mEl.childNodes
      for (let cIdx = 0; children && cIdx < children.length; cIdx += 1) {
        const child = children.item(cIdx)
        if (!child || child.nodeType !== 1) continue
        const el = child as XmlElement

        if (el.tagName === 'attributes') {
          const divVal = getChildNumber(el, 'divisions')
          if (divVal && divVal > 0) {
            divisions = divVal
          }

          const transposeEl = getFirstChildElement(el, 'transpose')
          if (transposeEl) {
            transposeOctave = getChildNumber(transposeEl, 'octave-change') ?? 0
          }

          const clefs = getChildElements(el, 'clef')
          for (let clIdx = 0; clIdx < clefs.length; clIdx += 1) {
            const clEl = clefs[clIdx]
            const staffNumAttr = parseInt(clEl.getAttribute('number') ?? '1', 10)
            const staffNum = Number.isFinite(staffNumAttr) ? staffNumAttr : 1
            const info = parseClefElement(clEl)
            clefByStaff.set(staffNum, info)
            if (!initialClef && staffNum === 1) {
              initialClef = info
            }
          }
        } else if (el.tagName === 'backup') {
          const dur = getChildNumber(el, 'duration') ?? 0
          cursorXml = Math.max(0, cursorXml - dur)
        } else if (el.tagName === 'forward') {
          const dur = getChildNumber(el, 'duration') ?? 0
          cursorXml += dur
        } else if (el.tagName === 'note') {
          noteSeq += 1
          const existingId = (el.getAttribute('id') ?? '').trim()
          let noteId = existingId || `nt-${partId}-m${measureNumber}-n${noteSeq}`
          while (usedNoteIds.has(noteId)) {
            noteSeq += 1
            noteId = `nt-${partId}-m${measureNumber}-n${noteSeq}`
          }
          usedNoteIds.add(noteId)
          el.setAttribute('id', noteId)

          const isGrace = getFirstChildElement(el, 'grace') !== null
          const isRest = getFirstChildElement(el, 'rest') !== null
          const isChord = getFirstChildElement(el, 'chord') !== null
          const voice = getChildText(el, 'voice') ?? '1'
          const staff = getChildNumber(el, 'staff') ?? 1
          const xmlDuration = isGrace ? 0 : (getChildNumber(el, 'duration') ?? 0)
          const noteType = getChildText(el, 'type')
          const dots = getChildElements(el, 'dot').length
          const accidental = getChildText(el, 'accidental')

          let noteStartXml = cursorXml
          if (isChord && lastNonChordStartXmlByVoice[voice] !== undefined) {
            noteStartXml = lastNonChordStartXmlByVoice[voice]
          } else if (!isGrace) {
            lastNonChordStartXmlByVoice[voice] = cursorXml
            cursorXml += xmlDuration
          }

          const startQuarter = measureStartQuarter + noteStartXml / divisions
          const durationQuarters = xmlDuration / divisions

          let pitch: Pitch | undefined
          let writtenMidi: number | undefined
          let soundingMidi: number | undefined

          if (!isRest) {
            const pitchEl = getFirstChildElement(el, 'pitch')
            if (pitchEl) {
              const stepRaw = (getChildText(pitchEl, 'step') ?? 'C').toUpperCase()
              const alter = getChildNumber(pitchEl, 'alter') ?? 0
              const octave = getChildNumber(pitchEl, 'octave') ?? 4
              if (isPitchStep(stepRaw)) {
                pitch = { step: stepRaw, alter, octave }
                writtenMidi = computeWrittenMidi(stepRaw, alter, octave)
                const staffClef = clefByStaff.get(staff) ?? {
                  kind: 'treble' as ClefKind,
                  octaveChange: 0
                }
                soundingMidi = writtenMidi + (staffClef.octaveChange + transposeOctave) * 12
              }
            }
          }

          const { tieStart, tieStop } = readTieFlags(el)
          const verses = getChildElements(el, 'lyric')
            .map((l, i) => ({
              number: l.getAttribute('number') || String(i + 1),
              ...readLyric(l)
            }))
            .filter((v): v is typeof v & { text: string } => !!v.text)
          const lyricInfo = verses[0] ?? ({} as { text?: string; syllabic?: string })

          if (!isRest && pitch) {
            partPitchedCount += 1
            totalNoteCount += 1
          }
          if (lyricInfo.text) {
            totalLyricCount += 1
          }

          notes.push({
            id: noteId,
            partId,
            measureNumber,
            voice,
            staff,
            isRest,
            isChord,
            pitch,
            writtenMidi,
            soundingMidi,
            startQuarter,
            durationQuarters,
            xmlDuration,
            divisions,
            type: noteType,
            dots,
            accidental,
            tieStart,
            tieStop,
            verses: verses.length ? verses : undefined,
            lyric: lyricInfo.text,
            lyricSyllabic: lyricInfo.syllabic
          })
        }
      }
    }

    const defaultClefInfo = initialClef ??
      clefByStaff.get(1) ?? { kind: 'treble' as ClefKind, octaveChange: 0 }

    parsedPartsMap.set(partId, {
      id: partId,
      name: partMeta.name,
      abbreviation: partMeta.abbreviation,
      defaultClef: defaultClefInfo.kind,
      clefOctaveChange: defaultClefInfo.octaveChange,
      noteCount: partPitchedCount,
      notes
    })
  }

  // Order parts according to <part-list>, plus any extra parts found
  const orderedParts: NormalizedPart[] = []
  const addedPartIds = new Set<string>()
  for (let i = 0; i < partOrder.length; i += 1) {
    const p = parsedPartsMap.get(partOrder[i])
    if (p) {
      orderedParts.push(p)
      addedPartIds.add(p.id)
    }
  }
  parsedPartsMap.forEach((p, id) => {
    if (!addedPartIds.has(id)) {
      orderedParts.push(p)
    }
  })

  const annotatedXml = serializeXmlDom(doc)

  return {
    annotatedXml,
    score: {
      title,
      composer,
      parts: orderedParts,
      measures: measureTimings,
      totalQuarters,
      defaultTempoBpm,
      stats: {
        partCount: orderedParts.length,
        measureCount: measureTimings.length,
        noteCount: totalNoteCount,
        lyricCount: totalLyricCount
      }
    }
  }
}
