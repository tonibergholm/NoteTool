import type { Element as XmlElement } from '@xmldom/xmldom'
import {
  getChildElements,
  getChildText,
  getFirstChildElement,
  parseXmlDom,
  serializeXmlDom,
  setOrCreateChildText
} from './xml-helpers.js'

interface CanonicalVoiceSpec {
  code: string
  name: string
  abbreviation: string
}

const CANONICAL_VOICES: Record<string, CanonicalVoiceSpec> = {
  S: { code: 'S', name: 'Soprano', abbreviation: 'S' },
  S1: { code: 'S1', name: 'Soprano 1', abbreviation: 'S1' },
  S2: { code: 'S2', name: 'Soprano 2', abbreviation: 'S2' },
  A: { code: 'A', name: 'Alto', abbreviation: 'A' },
  A1: { code: 'A1', name: 'Alto 1', abbreviation: 'A1' },
  A2: { code: 'A2', name: 'Alto 2', abbreviation: 'A2' },
  T: { code: 'T', name: 'Tenor', abbreviation: 'T' },
  T1: { code: 'T1', name: 'Tenor 1', abbreviation: 'T1' },
  T2: { code: 'T2', name: 'Tenor 2', abbreviation: 'T2' },
  B: { code: 'B', name: 'Bass', abbreviation: 'B' },
  B1: { code: 'B1', name: 'Bass 1', abbreviation: 'B1' },
  B2: { code: 'B2', name: 'Bass 2', abbreviation: 'B2' }
}

const SSAATTBB_ORDER = ['S1', 'S2', 'A1', 'A2', 'T1', 'T2', 'B1', 'B2'] as const
const SATB_ORDER = ['S', 'A', 'T', 'B'] as const

type SimpleClef = 'treble' | 'bass' | 'other'

function detectPartClef(partEl: XmlElement | undefined): SimpleClef {
  if (!partEl) return 'treble'
  const measures = getChildElements(partEl, 'measure')
  for (let i = 0; i < Math.min(3, measures.length); i += 1) {
    const attrs = getChildElements(measures[i], 'attributes')
    for (let j = 0; j < attrs.length; j += 1) {
      const clefEl = getFirstChildElement(attrs[j], 'clef')
      if (clefEl) {
        const sign = (getChildText(clefEl, 'sign') ?? 'G').toUpperCase()
        if (sign === 'F') return 'bass'
        if (sign === 'G') return 'treble'
        return 'other'
      }
    }
  }
  return 'treble'
}

function isGenericPartName(raw: string): boolean {
  const s = raw.trim().toLowerCase()
  return (
    s.length === 0 ||
    s === 'voice' ||
    s === 'voices' ||
    s === 'vocal' ||
    s === 'staff' ||
    /^part\s*\d*$/i.test(s) ||
    /^voice\s*\d*$/i.test(s)
  )
}

/**
 * Maps common 2-char Tesseract OCR misreads on choral part labels (e.g. SI -> S1,
 * 82 -> S2, Al -> A1, Tl -> T1, Bl -> B1) into canonical voice codes.
 */
function matchOcrChoirCode(rawName: string, clef: SimpleClef): string | null {
  const trimmed = rawName.trim()
  if (!trimmed) return null

  const compact = trimmed.replace(/\s+/g, '')
  const upper = compact.toUpperCase()

  // Exact canonical codes
  if (CANONICAL_VOICES[upper]) return upper

  // Full English voice names
  if (/^soprano\s*1$/i.test(trimmed)) return 'S1'
  if (/^soprano\s*2$/i.test(trimmed)) return 'S2'
  if (/^soprano$/i.test(trimmed)) return 'S'
  if (/^alto\s*1$/i.test(trimmed)) return 'A1'
  if (/^alto\s*2$/i.test(trimmed)) return 'A2'
  if (/^alto$/i.test(trimmed)) return 'A'
  if (/^tenor\s*1$/i.test(trimmed)) return 'T1'
  if (/^tenor\s*2$/i.test(trimmed)) return 'T2'
  if (/^tenor$/i.test(trimmed)) return 'T'
  if (/^bass\s*1$/i.test(trimmed)) return 'B1'
  if (/^bass\s*2$/i.test(trimmed)) return 'B2'
  if (/^bass$/i.test(trimmed)) return 'B'

  // Common 2-character OCR confusions (1/I/l/| and S/5/8 and B/8)
  if (/^[S5$][1Il|!]$/.test(compact)) return 'S1'
  if (/^[S5$][2Z]$/.test(compact)) return 'S2'
  if (/^[A4][1Il|!]$/.test(compact)) return 'A1'
  if (/^[A4][2Z]$/.test(compact)) return 'A2'
  if (/^[T7][1Il|!]$/.test(compact)) return 'T1'
  if (/^[T7][2Z]$/.test(compact)) return 'T2'
  if (/^B[1Il|!]$/.test(compact)) return 'B1'
  if (/^B[2Z]$/.test(compact)) return 'B2'

  // "81" / "82" depend on clef: treble -> S1/S2, bass -> B1/B2
  if (/^8[1Il|!]$/.test(compact)) return clef === 'bass' ? 'B1' : 'S1'
  if (/^8[2Z]$/.test(compact)) return clef === 'bass' ? 'B2' : 'S2'

  return null
}

function isClefCompatibleWithCode(code: string, clef: SimpleClef): boolean {
  if (code.startsWith('B')) return clef === 'bass'
  if (code.startsWith('S') || code.startsWith('A')) return clef === 'treble'
  return true // Tenor can appear on treble, treble-8vb, or bass
}

export interface NormalizePartNamesResult {
  xml: string
  changes: string[]
}

/**
 * Cleans up OMR-garbled choir voice names (e.g. SI/82/Al/Voice -> Soprano 1..Bass 2)
 * using OCR typo correction, neighbor pairing, and standard SATB/SSAATTBB layout inference.
 * Non-choral instrument names (e.g. Violin, Piano, Flute) are left untouched.
 */
export function normalizeChoirPartNames(rawXml: string): NormalizePartNamesResult {
  const doc = parseXmlDom(rawXml)
  const root = doc.documentElement!
  const partListEl = getFirstChildElement(root, 'part-list')
  if (!partListEl) return { xml: rawXml, changes: [] }

  const scoreParts = getChildElements(partListEl, 'score-part')
  if (scoreParts.length === 0) return { xml: rawXml, changes: [] }

  const partElById = new Map<string, XmlElement>()
  const partEls = getChildElements(root, 'part')
  for (let i = 0; i < partEls.length; i += 1) {
    const id = (partEls[i].getAttribute('id') ?? '').trim()
    if (id) partElById.set(id, partEls[i])
  }

  interface SlotInfo {
    scorePartEl: XmlElement
    partId: string
    originalName: string
    clef: SimpleClef
    generic: boolean
    code: string | null
  }

  const slots: SlotInfo[] = scoreParts.map((sp, idx) => {
    const partId = (sp.getAttribute('id') ?? '').trim() || `P${idx + 1}`
    const originalName = getChildText(sp, 'part-name') ?? ''
    const clef = detectPartClef(partElById.get(partId))
    const generic = isGenericPartName(originalName)
    const code = generic ? null : matchOcrChoirCode(originalName, clef)
    return { scorePartEl: sp, partId, originalName, clef, generic, code }
  })

  // Pass 1: Neighbor-pair completion for generic slots (e.g. A1 + Voice -> A1 + A2)
  for (let i = 0; i < slots.length; i += 1) {
    if (!slots[i].generic || slots[i].code) continue
    const prevCode = i > 0 ? slots[i - 1].code : null
    if (prevCode && /^[SATB]1$/.test(prevCode)) {
      const candidate = `${prevCode[0]}2`
      if (isClefCompatibleWithCode(candidate, slots[i].clef)) {
        slots[i].code = candidate
        continue
      }
    }
    const nextCode = i + 1 < slots.length ? slots[i + 1].code : null
    if (nextCode && /^[SATB]2$/.test(nextCode)) {
      const candidate = `${nextCode[0]}1`
      if (isClefCompatibleWithCode(candidate, slots[i].clef)) {
        slots[i].code = candidate
      }
    }
  }

  // Pass 2: Full 8-part SSAATTBB layout inference when clefs and recognized slots match
  if (slots.length === 8) {
    const allChoirOrGeneric = slots.every((s) => s.generic || s.code !== null)
    const clefsMatch8Part =
      slots[0].clef === 'treble' &&
      slots[1].clef === 'treble' &&
      slots[2].clef === 'treble' &&
      slots[3].clef === 'treble' &&
      slots[6].clef === 'bass' &&
      slots[7].clef === 'bass'
    if (allChoirOrGeneric && clefsMatch8Part) {
      for (let i = 0; i < 8; i += 1) {
        if (!slots[i].code) {
          slots[i].code = SSAATTBB_ORDER[i]
        }
      }
    }
  }

  // Pass 3: Full 4-part SATB layout inference when clefs and recognized slots match
  if (slots.length === 4) {
    const allChoirOrGeneric = slots.every((s) => s.generic || s.code !== null)
    const clefsMatch4Part =
      slots[0].clef === 'treble' &&
      slots[1].clef === 'treble' &&
      slots[3].clef === 'bass'
    if (allChoirOrGeneric && clefsMatch4Part) {
      for (let i = 0; i < 4; i += 1) {
        if (!slots[i].code) {
          slots[i].code = SATB_ORDER[i]
        }
      }
    }
  }

  // Apply normalized names and abbreviations to XML DOM
  const changes: string[] = []
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]
    if (!slot.code) continue
    const spec = CANONICAL_VOICES[slot.code]
    if (!spec) continue

    const currentAbbr = getChildText(slot.scorePartEl, 'part-abbreviation')
    if (slot.originalName !== spec.name || currentAbbr !== spec.abbreviation) {
      const displayRef =
        getFirstChildElement(slot.scorePartEl, 'part-name-display') ??
        getFirstChildElement(slot.scorePartEl, 'part-abbreviation') ??
        getFirstChildElement(slot.scorePartEl, 'score-instrument')
      setOrCreateChildText(doc, slot.scorePartEl, 'part-name', spec.name, displayRef)

      const abbrRef =
        getFirstChildElement(slot.scorePartEl, 'part-abbreviation-display') ??
        getFirstChildElement(slot.scorePartEl, 'score-instrument')
      setOrCreateChildText(
        doc,
        slot.scorePartEl,
        'part-abbreviation',
        spec.abbreviation,
        abbrRef
      )

      // Update part-name-display text if Audiveris emitted explicit display-text
      const displayEl = getFirstChildElement(slot.scorePartEl, 'part-name-display')
      if (displayEl) {
        const displayTexts = getChildElements(displayEl, 'display-text')
        if (displayTexts.length > 0) {
          while (displayTexts[0].firstChild) {
            displayTexts[0].removeChild(displayTexts[0].firstChild)
          }
          displayTexts[0].appendChild(doc.createTextNode(spec.name))
        }
      }

      changes.push(
        `${slot.partId}: "${slot.originalName || '(empty)'}" -> "${spec.name}" (${spec.abbreviation})`
      )
    }
  }

  return {
    xml: changes.length > 0 ? serializeXmlDom(doc) : rawXml,
    changes
  }
}

/**
 * Scans Audiveris log output for tempo markings (e.g. `bpm1:168` or
 * `metronome line "Fast and very lively ( = 168)"`) when Audiveris's
 * MetronomeInter failed to export `<sound tempo="..."/>`.
 */
export function extractTempoFromAudiverisLogs(logs: string[]): number | null {
  for (let i = 0; i < logs.length; i += 1) {
    const line = logs[i]
    const bpmMatch = line.match(/\bbpm1\s*:\s*(\d+(?:\.\d+)?)/i)
    if (bpmMatch) {
      const val = Math.round(Number(bpmMatch[1]))
      if (Number.isFinite(val) && val >= 30 && val <= 300) {
        return val
      }
    }
    const metroLine = line.match(/metronome[^"\n]*"[^"]*=\s*(\d{2,3})\b/i)
    if (metroLine) {
      const val = Math.round(Number(metroLine[1]))
      if (Number.isFinite(val) && val >= 30 && val <= 300) {
        return val
      }
    }
  }
  return null
}

/**
 * Sets (or injects) the initial score tempo `<sound tempo="..."/>` in Measure 1 of Part 1,
 * updating any conflicting Measure 1 tempo tags.
 */
export function setScoreTempoInXml(rawXml: string, tempoBpm: number): string {
  const rounded = Math.round(tempoBpm)
  if (!Number.isFinite(rounded) || rounded < 30 || rounded > 300) {
    throw new Error('Tempo BPM must be between 30 and 300.')
  }

  const doc = parseXmlDom(rawXml)
  const root = doc.documentElement
  if (!root) return rawXml

  const parts = getChildElements(root, 'part')
  if (parts.length === 0) return rawXml

  let updatedExistingSound = false
  for (let pIdx = 0; pIdx < parts.length; pIdx += 1) {
    const firstMeasure = getFirstChildElement(parts[pIdx], 'measure')
    if (!firstMeasure) continue

    const directSounds = getChildElements(firstMeasure, 'sound')
    for (let i = 0; i < directSounds.length; i += 1) {
      if (directSounds[i].getAttribute('tempo')) {
        directSounds[i].setAttribute('tempo', String(rounded))
        updatedExistingSound = true
      }
    }

    const dirs = getChildElements(firstMeasure, 'direction')
    for (let dIdx = 0; dIdx < dirs.length; dIdx += 1) {
      const dirEl = dirs[dIdx]
      const soundEl = getFirstChildElement(dirEl, 'sound')
      if (soundEl && soundEl.getAttribute('tempo')) {
        soundEl.setAttribute('tempo', String(rounded))
        updatedExistingSound = true
      }
      const dirTypes = getChildElements(dirEl, 'direction-type')
      for (let tIdx = 0; tIdx < dirTypes.length; tIdx += 1) {
        const metro = getFirstChildElement(dirTypes[tIdx], 'metronome')
        if (metro && getFirstChildElement(metro, 'per-minute')) {
          setOrCreateChildText(doc, metro, 'beat-unit', 'quarter', getFirstChildElement(metro, 'per-minute'))
          setOrCreateChildText(doc, metro, 'per-minute', String(rounded))
        }
      }
    }
  }

  if (!updatedExistingSound) {
    const firstMeasure = getFirstChildElement(parts[0], 'measure')
    if (firstMeasure) {
      const dirEl = doc.createElement('direction')
      dirEl.setAttribute('placement', 'above')
      const dirTypeEl = doc.createElement('direction-type')
      const metroEl = doc.createElement('metronome')
      setOrCreateChildText(doc, metroEl, 'beat-unit', 'quarter')
      setOrCreateChildText(doc, metroEl, 'per-minute', String(rounded))
      dirTypeEl.appendChild(metroEl)
      dirEl.appendChild(dirTypeEl)

      const soundEl = doc.createElement('sound')
      soundEl.setAttribute('tempo', String(rounded))
      dirEl.appendChild(soundEl)

      const attrsEl = getFirstChildElement(firstMeasure, 'attributes')
      const insertRef = attrsEl ? attrsEl.nextSibling : firstMeasure.firstChild
      if (insertRef) {
        firstMeasure.insertBefore(dirEl, insertRef)
      } else {
        firstMeasure.appendChild(dirEl)
      }
    }
  }

  return serializeXmlDom(doc)
}

/**
 * Injects a recovered tempo into Measure 1 ONLY if the MusicXML does not already declare one.
 */
export function injectTempoIfMissing(
  rawXml: string,
  tempoBpm: number
): { xml: string; injected: boolean } {
  const doc = parseXmlDom(rawXml)
  const root = doc.documentElement
  if (!root) return { xml: rawXml, injected: false }

  const parts = getChildElements(root, 'part')
  for (let pIdx = 0; pIdx < parts.length; pIdx += 1) {
    const firstMeasure = getFirstChildElement(parts[pIdx], 'measure')
    if (!firstMeasure) continue
    const directSounds = getChildElements(firstMeasure, 'sound')
    if (directSounds.some((s) => Boolean(s.getAttribute('tempo')))) {
      return { xml: rawXml, injected: false }
    }
    const dirs = getChildElements(firstMeasure, 'direction')
    for (let dIdx = 0; dIdx < dirs.length; dIdx += 1) {
      const s = getFirstChildElement(dirs[dIdx], 'sound')
      if (s && s.getAttribute('tempo')) {
        return { xml: rawXml, injected: false }
      }
      const dts = getChildElements(dirs[dIdx], 'direction-type')
      for (let tIdx = 0; tIdx < dts.length; tIdx += 1) {
        if (getFirstChildElement(dts[tIdx], 'metronome')) {
          return { xml: rawXml, injected: false }
        }
      }
    }
  }

  return { xml: setScoreTempoInXml(rawXml, tempoBpm), injected: true }
}
