import { backingLines, sungSection } from './section'
import { singingLanguage, syllables } from './syllables'
import { credit, guideCredit } from './credits'
import { addRoom } from './room'
import { voices, phrasing, rate, partSound } from './vocal'
import { buildPlaybackTimeline, type NormalizedScore } from '@notetool/shared'
import type { PlaybackConfig } from './audio-provider'

// Render a single pass in mono without requesting samples or recording the device.
export function practiceMix(score: NormalizedScore, config: PlaybackConfig) {
  const timeline = buildPlaybackTimeline(score, {
    tempoScale: config.tempoScale,
    startMeasure: config.startMeasure,
    endMeasure: config.endMeasure,
    countIn: config.countInEnabled
  })
  if (timeline.contentEndSec > 900)
    throw Error('Choose a passage under 15 minutes for export.')
  const samples = new Float32Array(
    Math.ceil(
      (timeline.contentEndSec +
        (config.room === 'church'
          ? 2.6
          : config.room === 'hall'
            ? 1.7
            : config.room === 'studio'
              ? 0.65
              : 0.12)) *
        rate
    )
  )
  function add(hz: number, start: number, length: number, gain: number, pure = false) {
    const offset = Math.round(start * rate)
    const size = Math.round(length * rate)
    const step = (2 * Math.PI * hz) / rate
    for (let i = 0; i < size && i + offset < samples.length; i++) {
      const envelope =
        Math.min(1, i / 100, (size - i) / 240) *
        (pure ? 0.8 : 0.55 + 0.45 * Math.exp((-4 * i) / rate))
      samples[offset + i] +=
        gain * envelope * (Math.sin(step * i) + (pure ? 0 : 0.2 * Math.sin(2 * step * i)))
    }
  }
  const lang = singingLanguage(config.soundMode)
  const words = lang ? syllables(score, lang, config.verse) : undefined
  const backing = words && backingLines(timeline.events, words)
  const solo = Object.values(config.partMix).some((v) => v.solo)
  for (const event of timeline.events) {
    const mix = config.partMix[event.partId]
    if (!mix || mix.muted || (solo && !mix.solo) || !mix.gain) continue
    const midi = Math.max(24, Math.min(108, event.soundingMidi + 12 * mix.octaveShift))
    if (words) {
      const offset = Math.round(event.startSec * rate)
      const [left, right] = sungSection(
        score,
        config,
        event,
        words.get(event.noteId) ?? 'A',
        midi,
        backing?.get(event.noteId)
      )
      for (let i = 0; i < left.length && i + offset < samples.length; i++)
        samples[offset + i] += (left[i] + right[i]) * 0.5 * mix.gain
      continue
    }
    const style = partSound(config.soundMode, config.myPartId === event.partId)
    if (style !== 'piano' && style !== 'pure') {
      const [left, right] = voices(
        score.parts.find((p) => p.id === event.partId),
        midi,
        style
      )
      const start = Math.round(event.startSec * rate)
      const points = phrasing(event.durationSec, style)
      let i = 0
      for (let n = 1; n < points.length; n++) {
        const [time, level] = points[n]
        const end = Math.round(time * rate)
        let gain = points[n - 1][1]
        const slope = (level - gain) / Math.max(1, end - i)
        for (; i < end && start + i < samples.length; i++) {
          const j = (i + start) % left.length
          samples[start + i] += mix.gain * gain * (left[j] + right[j]) * 0.5
          gain += slope
        }
      }
      continue
    }
    add(
      440 * 2 ** ((midi - 69) / 12),
      event.startSec,
      event.durationSec,
      mix.gain * 0.28,
      style === 'pure'
    )
  }
  for (const click of [
    ...timeline.countInClicks,
    ...(config.metronomeEnabled ? timeline.metronomeClicks : [])
  ])
    add(click.accent ? 1320 : 880, click.timeSec, 0.055, 0.16)
  addRoom(samples, rate, config.room ?? 'dry')
  let peak = 0
  for (const x of samples) peak = Math.max(peak, Math.abs(x))
  if (!peak) throw Error('The mix is silent. Check the selected range and voice levels.')
  const pcmEnd = 44 + 2 * samples.length
  const attribution =
    !!words || config.soundMode === 'classical' || config.soundMode === 'pop'
  const bytes = new TextEncoder().encode(
    (score.guide && words ? guideCredit + ' ' + credit : credit) + '\0'
  )
  const padded = bytes.length + (bytes.length % 2)
  const buffer = new ArrayBuffer(pcmEnd + (attribution ? 20 + padded : 0))
  const view = new DataView(buffer)
  const label = (index: number, name: string) =>
    new Uint8Array(buffer, index, name.length).set(new TextEncoder().encode(name))
  if (attribution) {
    label(pcmEnd, 'LIST')
    view.setUint32(pcmEnd + 4, 12 + padded, true)
    label(pcmEnd + 8, 'INFOICMT')
    view.setUint32(pcmEnd + 16, bytes.length, true)
    new Uint8Array(buffer, pcmEnd + 20).set(bytes)
  }
  label(0, 'RIFF')
  view.setUint32(4, buffer.byteLength - 8, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  label(36, 'data')
  view.setUint32(40, 2 * samples.length, true)
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + 2 * i, Math.round((30000 * samples[i]) / peak), true)
  return new Blob([buffer], { type: 'audio/wav' })
}
