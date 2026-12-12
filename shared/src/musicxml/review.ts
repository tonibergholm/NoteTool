import type { MeasureTiming, NormalizedScore } from '../types/score.js'

export interface BarReview {
  measure: MeasureTiming
  expected: number
  pitchWarnings: string[]
  spans: { part: string; quarters: number }[]
}

// Broad sounding ranges, used only for review. A soloist can legitimately exceed them.
const sections: [RegExp, number, number][] = [
  [/^(soprano|sop|s)(?=\b|\d)/i, 55, 86],
  [/^(alto|alt|a)(?=\b|\d)/i, 48, 79],
  [/^(tenor|ten|t)(?=\b|\d)/i, 43, 76],
  [/^(bass|basso|baritone|b)(?=\b|\d)/i, 34, 67]
]

function pitchName(midi: number) {
  return (
    ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][
      ((midi % 12) + 12) % 12
    ] +
    (Math.floor(midi / 12) - 1)
  )
}

// A pickup or intentionally irregular bar can be valid. Never change the music here.
export function reviewBars(score: NormalizedScore): BarReview[] {
  const bars = score.measures.map((measure): BarReview => ({
    measure,
    expected: (measure.beats * 4) / measure.beatType,
    pitchWarnings: [],
    spans: []
  }))
  for (const part of score.parts) {
    const section = sections.find(
      ([re]) => re.test(part.name.trim()) || re.test(part.abbreviation?.trim() ?? '')
    )
    const warnings = new Map<number, string>()
    const last = new Map<string, { midi: number; end: number }>()
    const ends = new Map<number, number>()
    for (const note of part.notes) {
      if (note.durationQuarters <= 0) continue
      const end = note.startQuarter + note.durationQuarters
      if (section && note.soundingMidi !== undefined && !note.isChord) {
        const midi = note.soundingMidi
        const line = note.staff + '-' + note.voice
        const prior = last.get(line)
        if (midi < section[1] || midi > section[2]) {
          warnings.set(note.measureNumber, 'unusual sounding pitch ' + pitchName(midi))
        } else if (
          prior &&
          Math.abs(prior.end - note.startQuarter) < 0.01 &&
          Math.abs(midi - prior.midi) > 16 &&
          !warnings.has(note.measureNumber)
        ) {
          warnings.set(
            note.measureNumber,
            'large leap from ' + pitchName(prior.midi) + ' to ' + pitchName(midi)
          )
        }
        last.set(line, { midi, end })
      }
      ends.set(note.measureNumber, Math.max(ends.get(note.measureNumber) ?? 0, end))
    }
    for (const bar of bars) {
      const end = ends.get(bar.measure.measureNumber) ?? bar.measure.startQuarter
      const warning = warnings.get(bar.measure.measureNumber)
      if (warning) bar.pitchWarnings.push((part.abbreviation || part.name) + ' · ' + warning)
      bar.spans.push({
        part: part.abbreviation || part.name,
        quarters: end - bar.measure.startQuarter
      })
    }
  }
  return bars.filter(
    ({ measure, expected, spans, pitchWarnings }) =>
      pitchWarnings.length > 0 ||
      Math.abs(measure.durationQuarters - expected) > 0.01 ||
      spans.some((s) => Math.abs(s.quarters - expected) > 0.01)
  )
}
