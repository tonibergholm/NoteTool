import type { NormalizedScore } from '@notetool/shared'
import type { PlaybackConfig } from './audio-provider'
import { rate } from './vocal'

const levels = Float32Array.from({ length: 256 }, (_, byte) => {
  const v = (byte << 24) >> 24
  return (Math.sign(v) * (256 ** (Math.abs(v) / 127) - 1)) / 255
})

// Overlap-add at similar waveform positions to change timing without
// changing the sung pitch. Anchor the first and last grains to consonants.
function fit(source: Float32Array, size: number) {
  const output = new Float32Array(size)
  const hop = Math.min(384, Math.floor(Math.min(size, source.length) / 4))
  if (hop < 8 || Math.abs(size - source.length) <= 2) {
    output.set(source.subarray(0, size))
    return output
  }
  output.set(source.subarray(0, hop * 2))
  const last = size - 2 * hop
  for (let dest = hop; dest < last + hop; dest += hop) {
    const target = Math.min(last, dest)
    const center = Math.round((target * (source.length - 2 * hop)) / last)
    let best = center,
      maximum = -Infinity
    if (target !== last) {
      const radius = Math.min(192, hop >> 1)
      const upper = Math.min(source.length - 2 * hop, center + radius)
      for (let pos = Math.max(0, center - radius); pos <= upper; pos += 3) {
        let xy = 0,
          xx = 1e-8
        for (let i = 0; i < hop; i += 8) {
          const x = source[pos + i]
          xy += x * output[target + i]
          xx += x * x
        }
        const corr = xy / Math.sqrt(xx)
        if (corr > maximum) {
          maximum = corr
          best = pos
        }
      }
    }
    for (let i = 0; i < hop; i++)
      output[target + i] += (source[best + i] - output[target + i]) * (i / hop)
    output.set(source.subarray(best + hop, best + 2 * hop), target + hop)
    if (target === last) break
  }
  return output
}

export function guideNote(
  score: NormalizedScore,
  config: PlaybackConfig,
  partId: string,
  noteId: string,
  duration: number,
  remaining = duration
) {
  if (config.soundMode !== 'sing-eng' || config.partMix[partId]?.octaveShift) return
  const data = score.guide?.clips[noteId]
  if (typeof data !== 'string' || !data.length) return
  const part = score.parts.find((p) => p.id === partId)
  if (
    config.verse &&
    config.verse !== part?.notes.find((n) => n.verses?.length)?.verses?.[0].number
  )
    return
  const bytes = atob(data)
  const source = new Float32Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) source[i] = levels[bytes.charCodeAt(i)]
  const size = Math.max(1, Math.round(duration * rate))
  const output = fit(source, size).subarray(Math.max(0, size - Math.round(remaining * rate)))
  const fade = Math.min(36, Math.floor(output.length / 2))
  for (let i = 0; i < fade; i++) {
    output[i] *= i / fade
    output[output.length - 1 - i] *= i / fade
  }
  return output
}
