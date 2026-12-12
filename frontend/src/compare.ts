import type { NormalizedScore } from '@notetool/shared'

// Chord pitches can be serialized in any order. MuseScore attaches the
// syllable to the first note, so compare lyrics by attack within each voice.
function bars(score: NormalizedScore) {
  const result = score.measures.map((m) => ({
    meter: JSON.stringify([m.beats, m.beatType, m.grouping, m.durationQuarters]),
    tempo: m.tempoBpm,
    notes: [] as string[],
    words: [] as string[],
    syllables: [] as string[]
  }))
  score.parts.forEach((part, index) => {
    for (const n of part.notes) {
      const i = n.measureNumber - 1
      const attack = [
        index,
        n.staff,
        n.voice,
        Math.round((n.startQuarter - score.measures[i].startQuarter) * 1e6)
      ]
      result[i].notes.push(
        JSON.stringify([
          ...attack,
          Math.round(n.durationQuarters * 1e6),
          n.soundingMidi,
          n.isRest,
          n.tieStart,
          n.tieStop
        ])
      )
      for (const v of n.verses ?? []) {
        result[i].words.push(JSON.stringify([...attack, v.number, v.text]))
        result[i].syllables.push(JSON.stringify([...attack, v.number, v.syllabic ?? 'single']))
      }
    }
  })
  return result
}

export function compareScores(original: NormalizedScore, other: NormalizedScore) {
  const a = bars(original),
    b = bars(other)
  const changes: Record<string, number[]> = {}
  const mark = (kind: string, i: number) => (changes[kind] ??= []).push(i + 1)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (!a[i] || !b[i]) {
      mark('Added or removed bars', i)
      continue
    }
    if (a[i].meter !== b[i].meter) mark('Meter or bar length', i)
    if (a[i].tempo !== b[i].tempo) mark('Tempo', i)
    for (const [key, label] of [
      ['notes', 'Notes, rests or ties'],
      ['words', 'Lyrics'],
      ['syllables', 'Syllable grouping']
    ] as const) {
      if (JSON.stringify(a[i][key].sort()) !== JSON.stringify(b[i][key].sort())) mark(label, i)
    }
  }
  return changes
}
