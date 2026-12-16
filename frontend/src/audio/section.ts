import type { NormalizedScore, ScheduledNoteEvent } from '@notetool/shared'
import type { PlaybackConfig } from './audio-provider'
import { guideNote } from './guide'
import { layerVowels } from './recorded'
import { phoneLengths, sing } from './singing'
import { rate } from './vocal'

// Stable variation keeps loops, seeking and downloaded tracks in sync.
function variation(id: string) {
  let seed = 2166136261
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
  seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b)
  return (seed >>> 0) / 4294967296
}

// Two quieter voices flank the clear, on-beat voice. Modulate the delay
// rather than the playback rate so long vowels never drift out of time.
function sideVoice(source: Float32Array, delay: number, phase: number) {
  const out = new Float32Array(source.length)
  const speed = (2 * Math.PI * (4.6 + phase)) / rate
  let low = 0
  let lag = delay
  let step = 0
  for (let i = 0; i < source.length; i++) {
    if (i % 32 === 0) {
      const t = i + 32
      const drift = 0.00048 * Math.sin((4 * t) / rate + phase * 6)
      const vibrato = 0.00014 * Math.sin(speed * t + phase * 6)
      step = (delay + rate * (drift + vibrato) - lag) / 32
    }
    lag += step
    const pos = i - lag
    if (pos < 0) continue
    const j = Math.floor(pos)
    const sample = source[j] + (pos - j) * (source[j + 1] - source[j])
    low += 0.48 * (sample - low)
    out[i] = low
  }
  return out
}

// Identify bars of repeated scat underneath a texted line. A single
// syllable shared with the melody is not enough to classify a part.
export function backingLines(events: ScheduledNoteEvent[], words: Map<string, string>) {
  const bars = new Map<number, Map<string, string[]>>()
  for (const e of events) {
    let parts = bars.get(e.measureNumber)
    if (!parts) {
      parts = new Map()
      bars.set(e.measureNumber, parts)
    }
    let line = parts.get(e.partId)
    if (!line) {
      line = []
      parts.set(e.partId, line)
    }
    line.push(e.noteId)
  }
  const backing = new Map<string, string[]>()
  const scat = /^(?:JIN|dIN|dA|bA|vA|lA|@|du|bAp|dAp|bAm)$/
  for (const parts of bars.values()) {
    const leads: string[] = []
    const rhythm: string[] = []
    for (const [part, ids] of parts) {
      const phones = ids.map((id) => words.get(id) ?? 'A')
      if (phones.every((p) => scat.test(p))) {
        if (ids.length >= 3 && new Set(phones).size < ids.length) rhythm.push(...ids)
      } else if (phones.some((p) => p !== 'A' && !scat.test(p))) leads.push(part)
    }
    if (leads.length) for (const id of rhythm) backing.set(id, leads)
  }
  return backing
}

export function sungSection(
  score: NormalizedScore,
  config: PlaybackConfig,
  event: ScheduledNoteEvent,
  phones: string,
  midi: number,
  leads?: string[],
  remaining = event.durationSec
) {
  const { partId, noteId, durationSec } = event
  const part = score.parts.find((p) => p.id === partId)
  const guide = guideNote(score, config, partId, noteId, durationSec)
  const section = (part?.name ?? '') + partId
  const source = guide ?? sing(phones, midi, durationSec, section, noteId)
  // Under the prepared soloist, blend independently phased recorded
  // vowels from the matching register. Leave consonants to the soloist.
  if (guide && /[AaEeIiOoUuV@RFY]/.test(phones)) {
    const vowels = new Float32Array(source.length)
    layerVowels(
      vowels,
      phones,
      phoneLengths(phones, source.length),
      midi,
      section,
      noteId,
      rate
    )
    const blend = midi < 60 ? 0.39 : 0.23
    for (let i = 0; i < source.length; i++) source[i] += vowels[i] * blend
  }
  const size = source.length
  const color = variation(partId)
  const human = variation(noteId)
  // A broad resonance around 800 Hz brings vowels forward without
  // increasing sibilance. Preserve more of the fundamental in bass parts.
  const tone = new Float32Array(size)
  let low = 0,
    band = 0,
    bass = 0,
    air = 0
  const cutoff = midi < 48 ? 0.024 : 0.047
  for (let i = 0; i < size; i++) {
    bass += cutoff * (source[i] - bass)
    const x = source[i] - bass
    air += 0.41 * (x - air)
    low += 0.225 * band
    band += 0.225 * (x - low - 0.92 * band)
    tone[i] = guide ? 0.57 * x + 0.62 * band : 0.06 * x + 0.32 * air + 0.81 * band
  }
  const left = sideVoice(tone, rate * (0.008 + 0.005 * human), color)
  const right = sideVoice(tone, rate * (0.015 + 0.006 * (1 - human)), 1 - color)

  const bar = score.measures[event.measureNumber - 1]
  const beat = event.startQuarter - (bar?.startQuarter ?? 0)
  const unit = bar?.beatType === 8 && bar.beats % 3 === 0 ? 1.5 : 1
  const strong = Math.abs(beat / unit - Math.round(beat / unit)) < 0.001
  const quick = event.endQuarter - event.startQuarter <= 0.51
  // Lead with the consonant, then lighten intervening weak syllables.
  const stress =
    quick && phones === '@'
      ? 0.56
      : quick && /^[Jd].*N$/.test(phones)
        ? 1.23
        : beat === 0
          ? 1.12
          : strong
            ? 1
            : quick
              ? 0.81
              : 0.94
  const backing =
    leads &&
    partId !== config.myPartId &&
    !config.partMix[partId]?.solo &&
    leads.some((id) => {
      const part = config.partMix[id]
      return part && !part.muted && part.gain > 0
    })
  const gain =
    (0.94 + human * 0.12) * (guide ? 0.45 + 0.55 * stress : stress) * (backing ? 0.37 : 1)
  const release = Math.max(1, Math.min(size * 0.13, rate * (0.017 + human * 0.015)))
  const attack = Math.max(1, Math.min(size * 0.15, rate * 0.009))
  const spread = guide ? 0.42 : 0.28
  const pan = (color - 0.5) * 0.32

  for (let i = 0; i < size; i++) {
    const a = left[i],
      b = right[i]
    const edge = Math.min(1, i / attack, (size - i - 1) / release)
    const arc = quick
      ? 1.12 - (0.33 * i) / size
      : 0.88 + 0.22 * 4 * (i / size) * (1 - i / size)
    const level = gain * edge * arc
    left[i] = level * (1 - pan) * (tone[i] + spread * (a + 0.24 * b))
    right[i] = level * (1 + pan) * (tone[i] + spread * (b + 0.24 * a))
  }
  const start = Math.max(0, size - Math.round(remaining * rate))
  return [left.subarray(start), right.subarray(start)]
}
