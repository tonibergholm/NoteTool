import type { MeasureTiming, NormalizedScore } from '../types/score.js'

export interface BarReview {
  measure: MeasureTiming
  expected: number
  spans: { part: string; quarters: number }[]
}

// A pickup or intentionally irregular bar can be valid. Never change the music here.
export function reviewBars(score: NormalizedScore): BarReview[] {
  const bars = score.measures.map((measure): BarReview => ({
    measure,
    expected: (measure.beats * 4) / measure.beatType,
    spans: []
  }))
  for (const part of score.parts) {
    const ends = new Map<number, number>()
    for (const note of part.notes) {
      if (note.durationQuarters <= 0) continue
      const end = note.startQuarter + note.durationQuarters
      ends.set(note.measureNumber, Math.max(ends.get(note.measureNumber) ?? 0, end))
    }
    for (const bar of bars) {
      const end = ends.get(bar.measure.measureNumber) ?? bar.measure.startQuarter
      bar.spans.push({
        part: part.abbreviation || part.name,
        quarters: end - bar.measure.startQuarter
      })
    }
  }
  return bars.filter(
    ({ measure, expected, spans }) =>
      Math.abs(measure.durationQuarters - expected) > 0.01 ||
      spans.some((s) => Math.abs(s.quarters - expected) > 0.01)
  )
}
