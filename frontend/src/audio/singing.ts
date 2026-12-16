import { layerVowels } from './recorded'
import { rate } from './vocal'

// Vowel and sonorant resonances in Hz. The first three resonances move
// independently of the fundamental, keeping the vowel stable across pitches.
const tract: Record<string, number[]> = {
  A: [780, 1180, 2700],
  a: [755, 1710, 2530],
  E: [580, 1830, 2500],
  e: [430, 2070, 2700],
  I: [390, 2020, 2650],
  i: [280, 2290, 3000],
  O: [570, 880, 2500],
  o: [430, 810, 2510],
  U: [445, 1050, 2240],
  u: [320, 735, 2340],
  V: [660, 1240, 2490],
  '@': [500, 1510, 2470],
  R: [490, 1340, 1660],
  F: [460, 1530, 2110],
  Y: [305, 1730, 2130],
  l: [360, 1070, 2750],
  r: [410, 1250, 1590],
  m: [255, 930, 2230],
  n: [275, 1680, 2460],
  N: [290, 1980, 2550],
  w: [290, 660, 2210],
  y: [270, 2350, 3030],
  b: [260, 820, 2220],
  d: [310, 1800, 2750],
  g: [320, 1700, 2200],
  v: [310, 1130, 2300],
  z: [330, 1780, 2620],
  D: [330, 1420, 2410],
  J: [340, 1850, 2600],
  Z: [365, 1790, 2520]
}
const noise: Record<string, number[]> = {
  s: [6400, 1550, 0.14],
  z: [5900, 1560, 0.09],
  f: [4050, 2450, 0.07],
  v: [3800, 2100, 0.052],
  T: [5100, 2400, 0.063],
  D: [4200, 2100, 0.045],
  S: [3250, 1000, 0.145],
  Z: [3100, 1030, 0.1],
  C: [3540, 1070, 0.16],
  J: [2910, 990, 0.13],
  h: [1280, 950, 0.06],
  X: [1850, 850, 0.09],
  t: [5700, 1740, 0.15],
  k: [2050, 1180, 0.13],
  p: [1350, 930, 0.09],
  d: [4680, 1540, 0.095],
  g: [2050, 960, 0.084],
  b: [1050, 750, 0.067]
}
function resonator() {
  let prev = 0,
    last = 0,
    a = 0,
    b = 0,
    c = 0
  return {
    tune(hz: number, width: number) {
      const r = Math.exp((-Math.PI * width) / rate)
      const angle = (2 * Math.PI * hz) / rate
      a = 2 * r * Math.cos(angle)
      b = r * r
      c = 2 * (1 - r) * Math.sin(angle)
    },
    run(value: number) {
      const x = a * last - b * prev + c * value
      prev = last
      last = x
      return x
    }
  }
}

export function phoneLengths(phones: string, size: number) {
  const nucleus = phones.search(/[AaEeIiOoUuV@RFY]/)
  const lengths = Array.from(phones, (phone, i) =>
    i === nucleus
      ? 0
      : Math.round(
          rate *
            (/[bdgptk]/.test(phone)
              ? 0.037
              : /[sSzZCJ]/.test(phone)
                ? 0.07
                : /[AaEeIiOoUuV@RFY]/.test(phone)
                  ? 0.095
                  : 0.055)
        )
  )
  const total = lengths.reduce((a, b) => a + b, 0)
  const scale = Math.min(1, (size * 0.59) / Math.max(1, total))
  const durations = lengths.map((x) => Math.floor(x * scale))
  durations[nucleus] = size - durations.reduce((a, b) => a + b, 0)
  return durations
}

// Generate a note with a shared pitch trajectory and crossfade its phones.
// Compress consonants on fast notes, giving the vowel all remaining time.
export function sing(phones: string, midi: number, duration: number, part: string, id = '') {
  const size = Math.max(1, Math.round(duration * rate))
  const pcm = new Float32Array(size)
  if (!/[AaEeIiOoUuV@RFY]/.test(phones)) phones += 'A'
  const durations = phoneLengths(phones, size)
  let seed = 3187
  for (const char of part + phones) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) | 0
  const scale = /sop|^[s]\d/i.test(part)
    ? 1.16
    : /alt|^[a]\d/i.test(part)
      ? 1.09
      : /bass|^[b]\d/i.test(part)
        ? 0.95
        : 1
  const hz = 440 * 2 ** ((midi - 69) / 12)
  const variation = (seed >>> 0) / 4294967296
  let phase = 0.93,
    phase2 = variation,
    speed = hz / rate
  let glottis = 0
  let spill = 0,
    spill2 = 0
  const one = resonator(),
    two = resonator(),
    three = resonator(),
    four = resonator()
  four.tune(3560 * scale, 360)
  let start = 0,
    previous = tract[phones[0]],
    prevLevel = 0
  const ramp = Math.min(0.008 * rate, size * 0.09)
  for (let n = 0; n < phones.length; n++) {
    const phone = phones[n]
    const count = durations[n]
    const blend = Math.min(
      Math.round(rate * (/[bdg]/.test(phones[n - 1] ?? '') ? 0.024 : 0.044)),
      count * 0.64
    )
    const target = tract[phone] ?? tract[phones[n + 1]] ?? previous ?? tract.A
    if (!previous) previous = target
    const nasal = /[mNn]/.test(phone)
    const level = nasal
      ? 0.54
      : /[lrwy]/.test(phone)
        ? 0.79
        : /[bdgvzDJZ]/.test(phone)
          ? 0.23
          : tract[phone]
            ? 1
            : 0
    const [center, width, gain] = noise[phone] ?? [0, 0, 0]
    const radius = Math.exp((-Math.PI * width) / rate)
    const coeff = 2 * radius * Math.cos((2 * Math.PI * center) / rate)
    const norm = Math.sqrt(2 * (1 - radius ** 2)) * Math.sin((2 * Math.PI * center) / rate)
    const stop = /[bdgptk]/.test(phone)
    let x1 = 0,
      x2 = 0
    for (let j = 0; j < count; j++) {
      const i = start + j
      const t = Math.min(1, j / blend)
      if (j % 16 === 0) {
        speed =
          (hz / rate) *
          (1 +
            0.005 * Math.sin((i * (30 + variation * 4)) / rate + variation * 6) -
            0.012 * Math.exp(-i / 470))
        const formant = (k: number) => scale * (previous[k] + (target[k] - previous[k]) * t)
        one.tune(formant(0), 100 + hz * 0.15)
        two.tune(formant(1), 122 + hz * 0.19)
        three.tune(formant(2), 170 + hz * 0.22)
      }
      phase += speed
      phase2 += (hz / rate) * (0.996 + 0.001 * variation)
      const next = phase >= 1 ? (phase - 1) / speed : 0
      const next2 = phase2 >= 1 ? (phase2 - 1) / (hz / rate) : 0
      const pulse =
        spill + (phase >= 1 ? next : 0) + 0.42 * (spill2 + (phase2 >= 1 ? next2 : 0))
      spill = phase >= 1 ? 1 - next : 0
      spill2 = phase2 >= 1 ? 1 - next2 : 0
      if (phase >= 1) phase--
      if (phase2 >= 1) phase2--
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const breath = seed / 2147483648
      // Smooth the glottal closure and retain some air on sustained vowels.
      glottis += 0.38 * (pulse - glottis)
      const excitation = glottis + breath * 0.018
      const amp = prevLevel + (level - prevLevel) * Math.min(1, t * 1.9)
      const nasalMix = nasal ? 0.12 : 1
      let sample =
        amp *
        (one.run(excitation) +
          nasalMix *
            (-0.55 * two.run(excitation) +
              0.24 * three.run(excitation) -
              0.088 * four.run(excitation)))
      if (gain) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0
        const x = coeff * x1 - radius * radius * x2 + (norm * seed) / 1240000000
        x2 = x1
        x1 = x
        const pos = j / count
        const env = stop
          ? pos < 0.55
            ? 0
            : Math.min(1, (pos - 0.55) * 35, (1 - pos) * 3)
          : Math.min(1, pos * 6, (1 - pos) * 5)
        sample += env * x * gain * (phone === 's' || phone === 'z' ? 0.072 : 0.09)
      }
      const release = Math.min(1, (size - i) / Math.min(size * 0.18, rate * 0.048))
      pcm[i] = sample * (0.97 - (0.12 * i) / size) * (0.52 + 0.48 * release)
    }
    previous = target
    prevLevel = level
    start += count
  }
  const gain = Math.min(18, 0.125 / Math.sqrt(pcm.reduce((sum, v) => sum + v * v, 0) / size))
  for (let i = 0; i < size; i++)
    pcm[i] =
      0.52 *
      Math.tanh((pcm[i] * gain) / 0.52) *
      Math.min(1, i / ramp, (size - 1 - i) / (ramp * 2))
  layerVowels(pcm, phones, durations, midi, part, id, rate)
  return pcm
}
