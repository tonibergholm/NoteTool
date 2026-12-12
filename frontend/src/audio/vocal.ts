import { isSinging } from './syllables'
import { ensemble } from './ensemble'
import type { SoundMode } from './audio-provider'

export const rate = 22050
export function partSound(mode: SoundMode, mine: boolean) {
  if (mode === 'focus-piano') return mine ? 'piano' : 'choir'
  // A single starting pitch has no syllable.
  return isSinging(mode) ? 'choir' : mode
}

type Vowel = 'choir' | 'ooh'
export type VocalMode = Vowel | 'classical' | 'pop'
type Section = { id: string; name: string }
const cycles = new Map<string, Float32Array[]>()
const buffers = new WeakMap<Float32Array[], AudioBuffer>()

// Shape a glottal harmonic spectrum around the vowel's resonant frequencies.
function waveform(hz: number, vowel: Vowel, scale: number) {
  const table = new Float32Array(513)
  const peaks =
    vowel === 'choir'
      ? [
          [760, 115, 3.8],
          [1190, 135, 2.4],
          [2650, 190, 1.9],
          [3450, 240, 1]
        ]
      : [
          [330, 85, 4],
          [770, 100, 1.35],
          [2300, 160, 1],
          [3100, 220, 0.6]
        ]
  for (let h = 1; h * hz < 5400; h++) {
    let weight = h === 1 ? 1.15 : 0.22
    for (const [center, width, strength] of peaks)
      weight += strength / (1 + (((h * hz) / scale - center) / width) ** 2)
    weight /= h ** 1.25
    const step = (2 * Math.PI * h) / 512
    const factor = 2 * Math.cos(step)
    let prev = -Math.sin(step),
      value = 0
    for (let i = 0; i < 512; i++) {
      table[i] += weight * value
      const next = factor * value - prev
      prev = value
      value = next
    }
  }
  const rms = Math.sqrt(table.reduce((sum, x) => sum + x * x, 0) / 512)
  for (let i = 0; i < 512; i++) table[i] /= rms
  table[512] = table[0]
  return table
}

export function voices(part: Section | undefined, midi: number, vowel: VocalMode) {
  midi = Math.max(24, Math.min(108, midi))
  const key = JSON.stringify([part?.id, part?.name, midi, vowel])
  const cached = cycles.get(key)
  if (cached) {
    cycles.delete(key)
    cycles.set(key, cached)
    return cached
  }
  const name = part?.name.toLowerCase() || ''
  const scale = /sop/.test(name)
    ? 1.19
    : /alt/.test(name)
      ? 1.1
      : /ten/.test(name)
        ? 1
        : /bass|barit/.test(name)
          ? 0.93
          : Math.max(0.93, Math.min(1.19, 1 + (midi - 55) * 0.011))
  let seed = 12345
  for (const char of key) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const channels =
    vowel === 'classical' || vowel === 'pop'
      ? ensemble(midi, name, random, vowel === 'pop', rate)
      : synthesized(midi, vowel, scale, random, seed)
  if (cycles.size >= 64) cycles.delete(cycles.keys().next().value!)
  cycles.set(key, channels)
  return channels
}
function synthesized(
  midi: number,
  vowel: Vowel,
  scale: number,
  random: () => number,
  seed: number
) {
  const hz = 440 * 2 ** ((midi - 69) / 12)
  const length = 2 * rate
  const overlap = 2205
  const channels = [new Float32Array(length), new Float32Array(length)]
  // Four singers per staff with independent vibrato, tuning and stereo placement.
  for (let singer = 0; singer < 4; singer++) {
    const pan = (singer - 1.5) * 0.24
    const table = waveform(hz, vowel, scale * (0.95 + 0.1 * random()))
    let phase = random() * 512
    const speed = ((4.6 + random() * 1.1) * 2 * Math.PI) / rate
    const delay = random() * 2 * Math.PI
    const depth = 0.005 + 0.004 * random()
    const base = ((512 * hz) / rate) * 2 ** (((singer - 1.5) * 4 + random() * 2 - 1) / 1200)
    // A little breath noise around the first formant softens the periodic tone.
    const resonance =
      1.89 * Math.cos((2 * Math.PI * scale * (vowel === 'choir' ? 760 : 330)) / rate)
    let noise = seed | 0
    let air = 0,
      previous = 0
    let step = base,
      level = 1
    for (let i = 0; i < length + overlap; i++) {
      if (i % 32 === 0) {
        step =
          base *
          (1 + depth * Math.sin(speed * i + delay) + 0.0015 * Math.sin((i * 7) / rate + delay))
        level =
          0.07 *
          (1 +
            0.09 * Math.sin(speed * i + delay + 0.7) +
            0.08 * Math.sin((i * 9) / rate + delay))
      }
      const k = phase | 0
      noise = (Math.imul(noise, 1664525) + 1013904223) | 0
      const next = resonance * air - 0.945 ** 2 * previous + noise * (0.002 / 4294967296)
      previous = air
      air = next
      const x = level * (air + table[k] + (phase - k) * (table[k + 1] - table[k]))
      phase += step
      if (phase >= 512) phase -= 512
      // Crossfade the extra tail onto the beginning for seamless held notes.
      const j = i % length
      const window = i < overlap ? i / overlap : i >= length ? 1 - j / overlap : 1
      channels[0][j] += x * window * (1 - pan)
      channels[1][j] += x * window * (1 + pan)
    }
  }
  return channels
}

export function vocalBuffer(ctx: AudioContext, channels: Float32Array[]) {
  let buffer = buffers.get(channels)
  if (!buffer) {
    buffer = ctx.createBuffer(2, channels[0].length, rate)
    channels.forEach((data, i) => buffer!.getChannelData(i).set(data))
    buffers.set(channels, buffer)
  }
  return buffer
}

export function phrasing(duration: number, mode: VocalMode = 'choir') {
  if (mode === 'classical' || mode === 'pop') {
    const pop = mode === 'pop'
    const attack = Math.min(pop ? 0.024 : 0.065, duration * 0.22)
    const release = Math.min(pop ? 0.072 : 0.044, duration * (pop ? 0.3 : 0.18))
    const swell = Math.min(0.48, duration * 0.5)
    return [
      [0, 0],
      [attack, pop ? 1 : 0.86],
      [swell, pop ? 0.89 : 1],
      [duration - release, 0.83],
      [duration, pop ? 0.12 : 0.42],
      [duration + (pop ? 0.035 : 0.09), 0]
    ]
  }
  const attack = Math.min(0.058, duration * 0.22)
  const hold = duration - Math.min(0.052, duration * 0.24)
  return [
    [0, 0],
    [attack, 1],
    [hold, 0.87],
    [duration, 0.29],
    [duration + 0.055, 0]
  ]
}
