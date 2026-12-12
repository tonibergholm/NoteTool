import type { Document as XmlDocument, Element as XmlElement } from '@xmldom/xmldom'
import type {
  AccidentalChoice,
  EditPatch,
  EditableNoteType,
  PatchApplyResult,
  ReassignPartPatch,
  RenamePartPatch,
  UpdateDurationPatch,
  UpdateLyricPatch,
  UpdatePitchPatch
} from '../types/patch.js'
import type { NormalizedNote, NormalizedScore } from '../types/score.js'
import { setScoreTempoInXml } from './normalize-parts.js'
import { parseMusicXml } from './parser.js'
import {
  getChildElements,
  getChildNumber,
  getChildText,
  getFirstChildElement,
  parseXmlDom,
  removeChildElementsByTag,
  serializeXmlDom,
  setOrCreateChildText
} from './xml-helpers.js'

const TYPE_QUARTERS: Record<EditableNoteType, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25
}

const QUARTERS_TO_TYPE: Array<{ quarters: number; type: EditableNoteType; dots: 0 | 1 }> = [
  { quarters: 6, type: 'whole', dots: 1 },
  { quarters: 4, type: 'whole', dots: 0 },
  { quarters: 3, type: 'half', dots: 1 },
  { quarters: 2, type: 'half', dots: 0 },
  { quarters: 1.5, type: 'quarter', dots: 1 },
  { quarters: 1, type: 'quarter', dots: 0 },
  { quarters: 0.75, type: 'eighth', dots: 1 },
  { quarters: 0.5, type: 'eighth', dots: 0 },
  { quarters: 0.375, type: '16th', dots: 1 },
  { quarters: 0.25, type: '16th', dots: 0 }
]

function findTypeForQuarters(
  quarters: number
): { type: EditableNoteType; dots: 0 | 1 } | null {
  for (let i = 0; i < QUARTERS_TO_TYPE.length; i += 1) {
    if (Math.abs(QUARTERS_TO_TYPE[i].quarters - quarters) < 1e-6) {
      return { type: QUARTERS_TO_TYPE[i].type, dots: QUARTERS_TO_TYPE[i].dots }
    }
  }
  return null
}

function findNoteElementById(doc: XmlDocument, noteId: string): XmlElement | null {
  const allNotes = doc.getElementsByTagName('note')
  for (let i = 0; i < allNotes.length; i += 1) {
    const el = allNotes.item(i) as XmlElement | null
    if (el && el.getAttribute('id') === noteId) {
      return el
    }
  }
  return null
}

function findNormalizedNote(
  score: NormalizedScore,
  noteId: string
): NormalizedNote | undefined {
  for (let p = 0; p < score.parts.length; p += 1) {
    const notes = score.parts[p].notes
    for (let n = 0; n < notes.length; n += 1) {
      if (notes[n].id === noteId) {
        return notes[n]
      }
    }
  }
  return undefined
}

function setNotePitchDom(
  doc: XmlDocument,
  noteEl: XmlElement,
  step: string,
  alter: number,
  octave: number,
  accidental?: AccidentalChoice
): void {
  removeChildElementsByTag(noteEl, 'rest')

  let pitchEl = getFirstChildElement(noteEl, 'pitch')
  const durEl = getFirstChildElement(noteEl, 'duration')
  if (!pitchEl) {
    pitchEl = doc.createElement('pitch')
    if (durEl) {
      noteEl.insertBefore(pitchEl, durEl)
    } else {
      noteEl.appendChild(pitchEl)
    }
  }

  const octaveEl = getFirstChildElement(pitchEl, 'octave')
  setOrCreateChildText(doc, pitchEl, 'step', step, octaveEl)
  if (alter !== 0) {
    setOrCreateChildText(
      doc,
      pitchEl,
      'alter',
      String(alter),
      getFirstChildElement(pitchEl, 'octave')
    )
  } else {
    removeChildElementsByTag(pitchEl, 'alter')
  }
  setOrCreateChildText(doc, pitchEl, 'octave', String(octave))

  if (accidental) {
    if (accidental === 'none') {
      removeChildElementsByTag(noteEl, 'accidental')
    } else {
      const insertRef =
        getFirstChildElement(noteEl, 'notations') ?? getFirstChildElement(noteEl, 'lyric')
      setOrCreateChildText(doc, noteEl, 'accidental', accidental, insertRef)
    }
  }
}

function setNoteDurationDom(
  doc: XmlDocument,
  noteEl: XmlElement,
  xmlDuration: number,
  noteType: EditableNoteType,
  dots: 0 | 1
): void {
  const voiceEl = getFirstChildElement(noteEl, 'voice')
  setOrCreateChildText(doc, noteEl, 'duration', String(xmlDuration), voiceEl)

  const dotRef =
    getFirstChildElement(noteEl, 'accidental') ??
    getFirstChildElement(noteEl, 'notations') ??
    getFirstChildElement(noteEl, 'lyric')
  setOrCreateChildText(doc, noteEl, 'type', noteType, dotRef)

  removeChildElementsByTag(noteEl, 'dot')
  if (dots === 1) {
    const dotEl = doc.createElement('dot')
    const afterType = getFirstChildElement(noteEl, 'type')?.nextSibling
    if (afterType) {
      noteEl.insertBefore(dotEl, afterType)
    } else {
      noteEl.appendChild(dotEl)
    }
  }
}

function collectTiedChainNoteIds(score: NormalizedScore, startNote: NormalizedNote): string[] {
  const part = score.parts.find((p) => p.id === startNote.partId)
  if (!part) return [startNote.id]

  const sameVoice = part.notes
    .filter(
      (n) =>
        !n.isRest && n.voice === startNote.voice && n.writtenMidi === startNote.writtenMidi
    )
    .sort((a, b) => a.startQuarter - b.startQuarter)

  const ids = new Set<string>([startNote.id])

  // Walk forward along tieStart -> tieStop
  let current = startNote
  while (current.tieStart) {
    const expectedStart = current.startQuarter + current.durationQuarters
    const next = sameVoice.find(
      (n) =>
        n.id !== current.id && n.tieStop && Math.abs(n.startQuarter - expectedStart) < 1e-4
    )
    if (!next || ids.has(next.id)) break
    ids.add(next.id)
    current = next
  }

  // Walk backward along tieStop <- tieStart
  current = startNote
  while (current.tieStop) {
    const prev = sameVoice.find(
      (n) =>
        n.id !== current.id &&
        n.tieStart &&
        Math.abs(n.startQuarter + n.durationQuarters - current.startQuarter) < 1e-4
    )
    if (!prev || ids.has(prev.id)) break
    ids.add(prev.id)
    current = prev
  }

  return Array.from(ids)
}

function applyUpdatePitch(
  doc: XmlDocument,
  score: NormalizedScore,
  patch: UpdatePitchPatch
): string | null {
  const noteEl = findNoteElementById(doc, patch.noteId)
  if (!noteEl) return `Note "${patch.noteId}" was not found.`
  if (getFirstChildElement(noteEl, 'rest')) {
    return 'Cannot change pitch on a rest.'
  }

  const targetNote = findNormalizedNote(score, patch.noteId)
  const shouldUpdateChain = patch.updateTiedChain !== false
  const chainIds =
    shouldUpdateChain && targetNote
      ? collectTiedChainNoteIds(score, targetNote)
      : [patch.noteId]

  for (let i = 0; i < chainIds.length; i += 1) {
    const el = findNoteElementById(doc, chainIds[i])
    if (el) {
      setNotePitchDom(
        doc,
        el,
        patch.step,
        patch.alter,
        patch.octave,
        i === 0 ? patch.accidental : 'none'
      )
    }
  }

  return null
}

function applyUpdateLyric(doc: XmlDocument, patch: UpdateLyricPatch): string | null {
  const noteEl = findNoteElementById(doc, patch.noteId)
  if (!noteEl) return `Note "${patch.noteId}" was not found.`
  if (getFirstChildElement(noteEl, 'rest')) {
    return 'Cannot attach a lyric to a rest.'
  }

  const trimmed = patch.text.trim()
  if (trimmed.length === 0) {
    removeChildElementsByTag(noteEl, 'lyric')
    return null
  }

  let lyricEl = getFirstChildElement(noteEl, 'lyric')
  if (!lyricEl) {
    lyricEl = doc.createElement('lyric')
    lyricEl.setAttribute('number', '1')
    noteEl.appendChild(lyricEl)
  }

  const existingTextEl = getFirstChildElement(lyricEl, 'text')
  if (!getFirstChildElement(lyricEl, 'syllabic')) {
    setOrCreateChildText(doc, lyricEl, 'syllabic', 'single', existingTextEl)
  }
  setOrCreateChildText(doc, lyricEl, 'text', trimmed)
  return null
}

function createRestNoteElement(
  doc: XmlDocument,
  xmlDuration: number,
  voice: string,
  staff: number,
  restType?: EditableNoteType,
  restDots?: 0 | 1
): XmlElement {
  const restNote = doc.createElement('note')
  restNote.appendChild(doc.createElement('rest'))
  setOrCreateChildText(doc, restNote, 'duration', String(xmlDuration))
  setOrCreateChildText(doc, restNote, 'voice', voice)
  if (restType) {
    setOrCreateChildText(doc, restNote, 'type', restType)
    if (restDots === 1) {
      restNote.appendChild(doc.createElement('dot'))
    }
  }
  if (staff > 1) {
    setOrCreateChildText(doc, restNote, 'staff', String(staff))
  }
  return restNote
}

function applyUpdateDuration(
  doc: XmlDocument,
  score: NormalizedScore,
  patch: UpdateDurationPatch
): string | null {
  const noteEl = findNoteElementById(doc, patch.noteId)
  if (!noteEl) return `Note "${patch.noteId}" was not found.`

  const normNote = findNormalizedNote(score, patch.noteId)
  if (!normNote) return `Note "${patch.noteId}" metadata was not found.`

  if (normNote.isChord) {
    return 'Duration edits on secondary chord notes are not supported in-app; edit in MuseScore Studio.'
  }
  if (normNote.tieStart || normNote.tieStop) {
    return 'Duration edits on tied notes are rejected to avoid breaking tie chains.'
  }

  const measureEl = noteEl.parentNode as XmlElement | null
  if (!measureEl || measureEl.tagName !== 'measure') {
    return 'Selected note is not inside a valid <measure>.'
  }

  const divisions = normNote.divisions
  const targetQuarters = TYPE_QUARTERS[patch.noteType] * (patch.dots === 1 ? 1.5 : 1)
  const rawNewXmlDur = targetQuarters * divisions
  const newXmlDuration = Math.round(rawNewXmlDur)
  if (Math.abs(rawNewXmlDur - newXmlDuration) > 1e-4 || newXmlDuration <= 0) {
    return `Selected duration (${patch.noteType}) is incompatible with measure divisions (${divisions}).`
  }

  const oldXmlDuration = normNote.xmlDuration
  const deltaXml = newXmlDuration - oldXmlDuration

  if (deltaXml === 0) {
    setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
    return null
  }

  // Locate same-voice siblings inside this measure
  const measureNotes = getChildElements(measureEl, 'note')
  const sameVoiceNonChord: XmlElement[] = []
  let targetIdx = -1

  for (let i = 0; i < measureNotes.length; i += 1) {
    const candidate = measureNotes[i]
    const v = getChildText(candidate, 'voice') ?? '1'
    const isChord = getFirstChildElement(candidate, 'chord') !== null
    if (v === normNote.voice && !isChord) {
      if (candidate === noteEl) {
        targetIdx = sameVoiceNonChord.length
      }
      sameVoiceNonChord.push(candidate)
    }
  }

  if (targetIdx === -1) {
    return 'Could not resolve voice slot in measure.'
  }

  const measureTiming = score.measures.find((m) => m.measureNumber === normNote.measureNumber)
  const measureCapacityXml = measureTiming
    ? Math.round(measureTiming.durationQuarters * divisions)
    : Infinity

  let currentVoiceTotalXml = 0
  for (let i = 0; i < sameVoiceNonChord.length; i += 1) {
    currentVoiceTotalXml += getChildNumber(sameVoiceNonChord[i], 'duration') ?? 0
  }

  const nextNoteEl = sameVoiceNonChord[targetIdx + 1] ?? null
  const nextIsRest = nextNoteEl !== null && getFirstChildElement(nextNoteEl, 'rest') !== null

  if (deltaXml < 0) {
    // Shortening the note: pad the gap with a rest or expand the following rest
    const gapXml = -deltaXml
    const gapQuarters = gapXml / divisions

    if (nextIsRest && nextNoteEl) {
      const nextDur = getChildNumber(nextNoteEl, 'duration') ?? 0
      const expandedRestXml = nextDur + gapXml
      const expandedSpec = findTypeForQuarters(expandedRestXml / divisions)
      setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
      if (expandedSpec) {
        setNoteDurationDom(
          doc,
          nextNoteEl,
          expandedRestXml,
          expandedSpec.type,
          expandedSpec.dots
        )
      } else {
        // Insert an extra clean rest instead of creating an irregular combined rest
        const gapSpec = findTypeForQuarters(gapQuarters)
        if (!gapSpec) {
          return 'Cannot represent remainder rest cleanly in this meter.'
        }
        const newRest = createRestNoteElement(
          doc,
          gapXml,
          normNote.voice,
          normNote.staff,
          gapSpec.type,
          gapSpec.dots
        )
        measureEl.insertBefore(newRest, nextNoteEl)
      }
      return null
    }

    const gapSpec = findTypeForQuarters(gapQuarters)
    if (!gapSpec) {
      return `Cannot insert remainder rest (${gapQuarters} beats) for this rhythmic change.`
    }

    setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
    const newRest = createRestNoteElement(
      doc,
      gapXml,
      normNote.voice,
      normNote.staff,
      gapSpec.type,
      gapSpec.dots
    )

    // Insert right after the note and any chord notes attached to it
    let insertBeforeNode = noteEl.nextSibling
    while (
      insertBeforeNode &&
      (insertBeforeNode.nodeType !== 1 ||
        ((insertBeforeNode as XmlElement).tagName === 'note' &&
          getFirstChildElement(insertBeforeNode as XmlElement, 'chord') !== null))
    ) {
      insertBeforeNode = insertBeforeNode.nextSibling
    }
    if (insertBeforeNode) {
      measureEl.insertBefore(newRest, insertBeforeNode)
    } else {
      measureEl.appendChild(newRest)
    }
    return null
  }

  // deltaXml > 0: lengthening the note
  if (nextIsRest && nextNoteEl) {
    const nextRestXml = getChildNumber(nextNoteEl, 'duration') ?? 0
    if (nextRestXml === deltaXml) {
      setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
      measureEl.removeChild(nextNoteEl)
      return null
    }
    if (nextRestXml > deltaXml) {
      const remainingRestXml = nextRestXml - deltaXml
      const remSpec = findTypeForQuarters(remainingRestXml / divisions)
      if (!remSpec) {
        return 'Remaining rest duration would not map to a standard note value.'
      }
      setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
      setNoteDurationDom(doc, nextNoteEl, remainingRestXml, remSpec.type, remSpec.dots)
      return null
    }
  }

  // Allow filling an under-capacity measure (common with incomplete OMR bars)
  if (currentVoiceTotalXml + deltaXml <= measureCapacityXml) {
    setNoteDurationDom(doc, noteEl, newXmlDuration, patch.noteType, patch.dots)
    return null
  }

  const barBeats = measureTiming ? measureTiming.durationQuarters : '?'
  const meterLabel = measureTiming
    ? `${measureTiming.beats}/${measureTiming.beatType}`
    : 'current meter'
  return `Duration change exceeds measure length (${barBeats} quarter beats in ${meterLabel}).`
}

function applyReassignPart(
  doc: XmlDocument,
  score: NormalizedScore,
  patch: ReassignPartPatch
): string | null {
  const sourceNorm = findNormalizedNote(score, patch.noteId)
  if (!sourceNorm) return `Note "${patch.noteId}" was not found.`
  if (sourceNorm.isRest || !sourceNorm.pitch) {
    return 'Cannot reassign a rest to another voice part.'
  }
  if (sourceNorm.partId === patch.targetPartId) {
    return 'Note already belongs to the selected voice part.'
  }

  const targetPart = score.parts.find((p) => p.id === patch.targetPartId)
  if (!targetPart) {
    return `Target part "${patch.targetPartId}" does not exist.`
  }

  const matchingRest = targetPart.notes.find(
    (candidate) =>
      candidate.isRest &&
      candidate.measureNumber === sourceNorm.measureNumber &&
      Math.abs(candidate.startQuarter - sourceNorm.startQuarter) < 1e-4 &&
      Math.abs(candidate.durationQuarters - sourceNorm.durationQuarters) < 1e-4
  )

  if (!matchingRest) {
    return `Target part "${targetPart.name}" does not have a matching rest at Bar ${sourceNorm.measureNumber} for this duration.`
  }

  const sourceEl = findNoteElementById(doc, sourceNorm.id)
  const targetRestEl = findNoteElementById(doc, matchingRest.id)
  if (!sourceEl || !targetRestEl) {
    return 'Could not locate XML nodes for part reassignment.'
  }

  // Copy pitch + accidental + lyric onto the target rest
  setNotePitchDom(
    doc,
    targetRestEl,
    sourceNorm.pitch.step,
    sourceNorm.pitch.alter,
    sourceNorm.pitch.octave,
    sourceNorm.accidental === 'sharp' ||
      sourceNorm.accidental === 'flat' ||
      sourceNorm.accidental === 'natural'
      ? sourceNorm.accidental
      : undefined
  )
  if (sourceNorm.lyric) {
    let lyricEl = getFirstChildElement(targetRestEl, 'lyric')
    if (!lyricEl) {
      lyricEl = doc.createElement('lyric')
      lyricEl.setAttribute('number', '1')
      targetRestEl.appendChild(lyricEl)
    }
    setOrCreateChildText(doc, lyricEl, 'syllabic', sourceNorm.lyricSyllabic ?? 'single')
    setOrCreateChildText(doc, lyricEl, 'text', sourceNorm.lyric)
  }

  // Convert source note into a rest
  removeChildElementsByTag(sourceEl, 'pitch')
  removeChildElementsByTag(sourceEl, 'accidental')
  removeChildElementsByTag(sourceEl, 'lyric')
  removeChildElementsByTag(sourceEl, 'tie')
  const durEl = getFirstChildElement(sourceEl, 'duration')
  const restEl = doc.createElement('rest')
  if (durEl) {
    sourceEl.insertBefore(restEl, durEl)
  } else {
    sourceEl.appendChild(restEl)
  }

  return null
}

function applyRenamePart(doc: XmlDocument, patch: RenamePartPatch): string | null {
  const trimmedName = patch.name.trim()
  if (!trimmedName) {
    return 'Part name cannot be empty.'
  }

  const root = doc.documentElement
  if (!root) return 'Invalid MusicXML document.'
  const partListEl = getFirstChildElement(root, 'part-list')
  if (!partListEl) return 'MusicXML document is missing <part-list>.'

  const scoreParts = getChildElements(partListEl, 'score-part')
  const target = scoreParts.find((sp) => (sp.getAttribute('id') ?? '').trim() === patch.partId)
  if (!target) {
    return `Part "${patch.partId}" was not found.`
  }

  const displayRef =
    getFirstChildElement(target, 'part-name-display') ??
    getFirstChildElement(target, 'part-abbreviation') ??
    getFirstChildElement(target, 'score-instrument')
  setOrCreateChildText(doc, target, 'part-name', trimmedName, displayRef)

  if (patch.abbreviation !== undefined && patch.abbreviation.trim().length > 0) {
    const abbrRef =
      getFirstChildElement(target, 'part-abbreviation-display') ??
      getFirstChildElement(target, 'score-instrument')
    setOrCreateChildText(doc, target, 'part-abbreviation', patch.abbreviation.trim(), abbrRef)
  }

  const displayEl = getFirstChildElement(target, 'part-name-display')
  if (displayEl) {
    const displayTexts = getChildElements(displayEl, 'display-text')
    if (displayTexts.length > 0) {
      while (displayTexts[0].firstChild) {
        displayTexts[0].removeChild(displayTexts[0].firstChild)
      }
      displayTexts[0].appendChild(doc.createTextNode(trimmedName))
    }
  }

  return null
}

/**
 * Deterministically replays a sequence of EditPatches on a fresh DOM parse
 * of baseAnnotatedXml. Never mutates the base string in-place.
 */
export function applyPatches(
  baseAnnotatedXml: string,
  patches: EditPatch[]
): PatchApplyResult {
  const initialParsed = parseMusicXml(baseAnnotatedXml)
  let currentXml = initialParsed.annotatedXml
  let currentScore = initialParsed.score

  for (let i = 0; i < patches.length; i += 1) {
    const patch = patches[i]
    if (patch.type === 'set_tempo') {
      const bpm = Math.round(patch.tempoBpm)
      if (!Number.isFinite(bpm) || bpm < 30 || bpm > 300) {
        return {
          ok: false,
          error: 'Tempo BPM must be between 30 and 300.',
          failedPatchId: patch.id
        }
      }
      const updatedTempoXml = setScoreTempoInXml(currentXml, bpm)
      const reparsed = parseMusicXml(updatedTempoXml)
      currentXml = reparsed.annotatedXml
      currentScore = reparsed.score
      continue
    }

    const doc = parseXmlDom(currentXml)
    let rejection: string | null = null

    if (patch.type === 'set_meter') {
      if (
        !Number.isInteger(patch.bar) ||
        !Array.isArray(patch.groups) ||
        !patch.groups.length ||
        patch.groups.some((n) => !Number.isInteger(n) || n < 1) ||
        patch.groups.reduce((a, b) => a + b, 0) > 32 ||
        ![1, 2, 4, 8, 16, 32].includes(patch.denominator)
      )
        rejection = 'Invalid meter or grouping.'
      else
        for (const part of getChildElements(doc.documentElement!, 'part')) {
          const measure = getChildElements(part, 'measure')[patch.bar - 1]
          if (!measure) {
            rejection = 'Bar missing in one or more parts.'
            break
          }
          let attr = getFirstChildElement(measure, 'attributes')
          if (!attr) {
            attr = doc.createElement('attributes')
            measure.insertBefore(attr, measure.firstChild)
          }
          removeChildElementsByTag(attr, 'time')
          const time = doc.createElement('time')
          attr.insertBefore(
            time,
            getChildElements(attr).find((el) =>
              ['staves', 'clef', 'transpose', 'staff-details', 'measure-style'].includes(
                el.tagName
              )
            ) ?? null
          )
          setOrCreateChildText(doc, time, 'beats', patch.groups.join('+'))
          setOrCreateChildText(doc, time, 'beat-type', String(patch.denominator))
        }
    } else if (patch.type === 'update_pitch') {
      rejection = applyUpdatePitch(doc, currentScore, patch)
    } else if (patch.type === 'update_lyric') {
      rejection = applyUpdateLyric(doc, patch)
    } else if (patch.type === 'update_duration') {
      rejection = applyUpdateDuration(doc, currentScore, patch)
    } else if (patch.type === 'reassign_part') {
      rejection = applyReassignPart(doc, currentScore, patch)
    } else if (patch.type === 'rename_part') {
      rejection = applyRenamePart(doc, patch)
    }

    if (rejection) {
      return {
        ok: false,
        error: rejection,
        failedPatchId: patch.id
      }
    }

    const reparsed = parseMusicXml(serializeXmlDom(doc))
    currentXml = reparsed.annotatedXml
    currentScore = reparsed.score
  }

  return {
    ok: true,
    xml: currentXml,
    score: currentScore,
    appliedCount: patches.length
  }
}
