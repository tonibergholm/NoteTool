import { isSinging } from './audio/syllables'
import type { NormalizedScore } from '@notetool/shared'
import type { PlaybackConfig } from './audio/audio-provider'

export interface Passage {
  name: string
  start: number
  end: number
  speed: number
}

export interface Practice extends PlaybackConfig {
  bar: number
  zoom: number
  focus: boolean
  notes?: Record<string, string>
  passages: Passage[]
}

export const lastPieceKey = 'choir.last.v1'

export function lastPiece() {
  try {
    return localStorage.getItem(lastPieceKey)
  } catch {
    return null
  }
}

export function savePractice(key: string, value: Practice) {
  try {
    localStorage.setItem('choir.practice.v1.' + key, JSON.stringify(value))
    localStorage.setItem(lastPieceKey, key)
    return true
  } catch {
    return false
  }
}

export function readPractice(key: string, score: NormalizedScore): Practice | null {
  try {
    const p: Practice = JSON.parse(localStorage.getItem('choir.practice.v1.' + key) || 'null')
    const bar = (n: number) => Number.isInteger(n) && n >= 1 && n <= score.measures.length
    const speed = (n: number) => Number.isFinite(n) && n >= 0.5 && n <= 2
    if (
      !p ||
      !bar(p.startMeasure) ||
      !bar(p.endMeasure) ||
      p.startMeasure > p.endMeasure ||
      !bar(p.bar) ||
      p.bar < p.startMeasure ||
      p.bar > p.endMeasure ||
      !speed(p.tempoScale) ||
      !Number.isFinite(p.zoom) ||
      p.zoom < 0.55 ||
      p.zoom > 1.5 ||
      ![p.focus, p.loopEnabled, p.countInEnabled, p.metronomeEnabled].every(
        (v) => typeof v === 'boolean'
      ) ||
      (p.room !== undefined && !['dry', 'studio', 'hall', 'church'].includes(p.room)) ||
      (p.verse !== undefined && typeof p.verse !== 'string') ||
      (!isSinging(p.soundMode) &&
        !['classical', 'pop', 'focus-piano', 'piano', 'pure', 'choir', 'ooh'].includes(
          p.soundMode
        )) ||
      !score.parts.some((part) => part.id === p.myPartId)
    )
      return null
    for (const part of score.parts) {
      const m = p.partMix[part.id]
      if (
        !m ||
        !Number.isFinite(m.gain) ||
        m.gain < 0 ||
        m.gain > 1.5 ||
        ![-1, 0, 1].includes(m.octaveShift) ||
        typeof m.muted !== 'boolean' ||
        typeof m.solo !== 'boolean'
      )
        return null
    }
    if (
      p.notes !== undefined &&
      (!p.notes ||
        Array.isArray(p.notes) ||
        typeof p.notes !== 'object' ||
        Object.values(p.notes).some((n) => typeof n !== 'string'))
    )
      p.notes = {}
    p.passages = p.passages.filter(
      (v) =>
        typeof v.name === 'string' &&
        bar(v.start) &&
        bar(v.end) &&
        v.start <= v.end &&
        speed(v.speed)
    )
    return p
  } catch {
    return null
  }
}

export function entrance(
  score: NormalizedScore,
  partId: string | null,
  bar: number,
  end: number
) {
  const part = score.parts.find((p) => p.id === partId)
  return part?.notes.find(
    (n) =>
      n.measureNumber >= bar &&
      n.measureNumber <= end &&
      n.soundingMidi !== undefined &&
      !n.isRest &&
      n.durationQuarters > 0
  )
}

// Part IDs are local to a file. Carry only a singer's explicit section choice
// between editions and require a unique name match before applying it.
export function rememberSection(name: string) {
  try {
    localStorage.setItem('choir.section.v1', name)
  } catch {
    /* Private browsing. */
  }
}
export function preferredSection(score: NormalizedScore) {
  try {
    const previous = localStorage.getItem('choir.section.v1')
    if (!previous) return null
    const matched = score.parts.filter(
      (p) => p.name.trim().toLowerCase() === previous.trim().toLowerCase()
    )
    return { previous, id: matched.length === 1 ? matched[0].id : null }
  } catch {
    return null
  }
}
