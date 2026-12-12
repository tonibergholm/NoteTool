import type { MeasureTiming } from '@notetool/shared'

export function barLabel(m: MeasureTiming) {
  const position = String(m.measureNumber)
  const printed =
    m.printed && m.printed !== position ? m.printed + ' (' + position + ')' : position
  return [m.rehearsal, printed].filter(Boolean).join(' · ')
}

export function sections(measures: MeasureTiming[]) {
  const marked = measures.filter((m) => m.rehearsal)
  return marked.map((m, i) => ({
    name: m.rehearsal!,
    start: m.measureNumber,
    end: (marked[i + 1]?.measureNumber ?? measures.length + 1) - 1
  }))
}

// Playback positions are local to one edition. Only suggest unambiguous matches.
export function suggestBar(old: MeasureTiming, measures: MeasureTiming[]) {
  if (old.rehearsal) {
    const marks = measures.filter((m) => m.rehearsal === old.rehearsal)
    if (marks.length === 1) return marks[0].measureNumber
  }
  if (!old.printed) return 0
  const matches = measures.filter((m) => m.printed === old.printed)
  return matches.length === 1 ? matches[0].measureNumber : 0
}
