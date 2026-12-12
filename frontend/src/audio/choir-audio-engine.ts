import { guideNote } from './guide'
import { singingLanguage, syllables } from './syllables'
import { sing } from './singing'
import { connectRoom } from './room'
import { rate, voices, phrasing, vocalBuffer, partSound } from './vocal'
import {
  buildPlaybackTimeline,
  type NormalizedScore,
  type PlaybackTimeline
} from '@notetool/shared'
import { CacheStorage, SplendidGrandPiano } from 'smplr'
import type {
  AudioProvider,
  PartMixSettings,
  PlaybackConfig,
  PlaybackSnapshot,
  SoundMode
} from './audio-provider'

interface ActiveVoice {
  stop: (when?: number) => void
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    AudioContext?: typeof AudioContext
    webkitAudioContext?: typeof AudioContext
  }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

export class ChoirAudioEngine implements AudioProvider {
  private words?: Map<string, string>
  private ctx: AudioContext | null = null
  private clearRoom?: () => void
  private masterGain: GainNode | null = null
  private compressor: DynamicsCompressorNode | null = null
  private foregroundGain: GainNode | null = null
  private metronomeGain: GainNode | null = null
  private partGainNodes = new Map<string, GainNode>()

  private piano: ReturnType<typeof SplendidGrandPiano> | null = null
  private smplrStatus: PlaybackSnapshot['smplrStatus'] = 'idle'

  private score: NormalizedScore | null = null
  private timeline: PlaybackTimeline | null = null
  private config: PlaybackConfig = {
    tempoScale: 1,
    startMeasure: 1,
    endMeasure: 1,
    loopEnabled: false,
    metronomeEnabled: false,
    countInEnabled: true,
    soundMode: 'classical',
    myPartId: null,
    partMix: {}
  }

  private status: PlaybackSnapshot['status'] = 'stopped'
  private anchorAudioTime = 0
  // The scheduler can be one loop ahead of the audible playback position.
  private scheduleAnchor = 0
  onFasterLoop?: (speed: number) => void
  private nextCycle?: { timeline: PlaybackTimeline; speed: number; anchor: number }

  private lastBar = 0
  private lastCountIn = false
  private pausedTimelineSec = 0
  private nextNoteIdx = 0
  private nextCountInIdx = 0
  private nextMetroIdx = 0
  private schedulerTimer: number | null = null
  private activeVoices = new Set<ActiveVoice>()
  private listeners = new Set<(snap: PlaybackSnapshot) => void>()

  /**
   * Must be invoked synchronously inside a click/tap event for Safari 15 / iPadOS unlock.
   */
  unlock(): void {
    const Ctor = getAudioContextCtor()
    if (!Ctor) return

    if (!this.ctx) {
      this.ctx = new Ctor()
      this.compressor = this.ctx.createDynamicsCompressor()
      this.compressor.threshold.value = -10
      this.compressor.knee.value = 12
      this.compressor.ratio.value = 4
      this.compressor.attack.value = 0.004
      this.compressor.release.value = 0.15

      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = 0.9
      this.masterGain.connect(this.compressor)
      this.refreshRoom()
      this.compressor.connect(this.ctx.destination)

      this.foregroundGain = this.ctx.createGain()
      this.foregroundGain.gain.value = 1
      this.foregroundGain.connect(this.masterGain)

      this.metronomeGain = this.ctx.createGain()
      this.metronomeGain.gain.value = 0.55
      this.metronomeGain.connect(this.masterGain)

      this.syncAllGainNodes()
    }
    this.ensurePiano()
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume()
    }

    // Play an inaudible 1-sample buffer to satisfy iPadOS 15 Web Audio gesture lock
    try {
      const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate)
      const src = this.ctx.createBufferSource()
      src.buffer = buf
      src.connect(this.ctx.destination)
      src.start(0)
    } catch {
      // Ignore
    }
  }

  previewPitch(midi: number): void {
    this.unlock()
    if (!this.ctx || !this.masterGain) return
    this.stopActiveVoices()
    this.triggerWebAudioNote(
      this.masterGain,
      midi,
      this.ctx.currentTime + 0.03,
      1.4,
      partSound(this.config.soundMode, true),
      this.config.myPartId
    )
  }

  private ensurePiano() {
    if (
      !this.ctx ||
      this.smplrStatus !== 'idle' ||
      !['piano', 'focus-piano'].includes(this.config.soundMode)
    )
      return
    if (document.getElementById('choir-edition')) this.smplrStatus = 'fallback'
    else this.initSmplrPianoInBackground()
  }

  private initSmplrPianoInBackground(): void {
    if (!this.ctx || !this.foregroundGain || this.piano) return
    this.smplrStatus = 'loading'
    this.notify()

    try {
      let storage: ReturnType<typeof CacheStorage> | undefined
      try {
        storage = CacheStorage('notetool-smplr')
      } catch {
        storage = undefined
      }

      const instance = SplendidGrandPiano(this.ctx, {
        destination: this.foregroundGain,
        decayTime: 0.45,
        storage
      })
      this.piano = instance
      void instance.load
        .then(() => {
          this.smplrStatus = 'ready'
          this.notify()
        })
        .catch(() => {
          this.smplrStatus = 'fallback'
          this.notify()
        })
    } catch {
      this.smplrStatus = 'fallback'
      this.notify()
    }
  }

  loadScore(score: NormalizedScore): void {
    const wasPlaying = this.status === 'playing'
    this.stop()
    this.score = score
    const totalMeasures = Math.max(1, score.measures.length)
    this.config.startMeasure = Math.max(1, Math.min(totalMeasures, this.config.startMeasure))
    this.config.endMeasure = Math.max(
      this.config.startMeasure,
      Math.min(totalMeasures, this.config.endMeasure || totalMeasures)
    )
    this.rebuildTimeline()
    this.syncAllGainNodes()
    if (wasPlaying) {
      void this.play(score)
    } else {
      this.notify()
    }
  }

  updateConfig(partial: Partial<PlaybackConfig>): void {
    const prevTempo = this.config.tempoScale
    const prevVerse = this.config.verse
    const prevSound = this.config.soundMode
    const prevStart = this.config.startMeasure
    const prevEnd = this.config.endMeasure
    const prevCountIn = this.config.countInEnabled
    const prevLoop = this.config.loopEnabled
    const previousStart = this.timeline?.contentStartSec ?? 0
    const elapsed =
      this.status === 'playing' && this.ctx
        ? Math.max(0, this.ctx.currentTime - this.anchorAudioTime)
        : this.pausedTimelineSec

    const snapBefore = this.getSnapshot()
    const previousRoom = this.config.room
    this.config = { ...this.config, ...partial }
    if (this.config.room !== previousRoom) this.refreshRoom()

    if (prevSound !== this.config.soundMode) this.ensurePiano()
    const timingChanged =
      prevVerse !== this.config.verse ||
      prevSound !== this.config.soundMode ||
      prevTempo !== this.config.tempoScale ||
      prevStart !== this.config.startMeasure ||
      prevEnd !== this.config.endMeasure ||
      prevCountIn !== this.config.countInEnabled ||
      (prevLoop && !this.config.loopEnabled && this.scheduleAnchor > this.anchorAudioTime)

    if (partial.partMix || partial.myPartId !== undefined) {
      this.syncAllGainNodes()
    }

    if (timingChanged && this.score) {
      const targetQuarter = snapBefore.currentQuarter
      const wasPlaying = this.status === 'playing'
      this.stopActiveVoices()
      this.rebuildTimeline()
      if (this.timeline && this.status !== 'stopped') {
        const tl = this.timeline
        const sec =
          snapBefore.isCountIn && previousStart > 0
            ? (elapsed / previousStart) * tl.contentStartSec
            : targetQuarter >= tl.rangeEndQuarter
              ? tl.contentStartSec
              : this.quarterToContentSec(targetQuarter)
        if (wasPlaying && this.ctx) {
          this.anchorAudioTime = this.ctx.currentTime - sec + 0.03
          this.resetIndicesToTime(sec, sec >= tl.contentStartSec)
        } else {
          this.pausedTimelineSec = sec
        }
      }
      this.notify()
    }
  }

  async play(score: NormalizedScore): Promise<void> {
    this.unlock()
    if (!this.ctx) return
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume()
    }

    if (this.score !== score || !this.timeline) {
      this.score = score
      this.rebuildTimeline()
    }
    if (!this.timeline) return

    this.syncAllGainNodes()

    this.stopActiveVoices()
    const resuming = this.status === 'paused'
    this.status = 'playing'
    if (resuming) {
      this.anchorAudioTime = this.ctx.currentTime - this.pausedTimelineSec + 0.04
      this.resetIndicesToTime(
        this.pausedTimelineSec,
        this.pausedTimelineSec >= this.timeline.contentStartSec
      )
    } else {
      this.pausedTimelineSec = 0
      this.anchorAudioTime = this.ctx.currentTime + 0.06
      this.resetIndicesToTime(0, false)
    }

    this.notify()
    this.startSchedulerLoop()
  }

  pause(): void {
    if (this.status !== 'playing' || !this.ctx) return
    this.pausedTimelineSec = Math.max(0, this.ctx.currentTime - this.anchorAudioTime)
    this.status = 'paused'
    this.stopSchedulerLoop()
    this.stopActiveVoices()
    this.notify()
  }

  stop(): void {
    this.stopSchedulerLoop()
    this.stopActiveVoices()
    this.status = 'stopped'
    this.pausedTimelineSec = 0
    this.nextNoteIdx = 0
    this.nextCountInIdx = 0
    this.nextMetroIdx = 0
    this.notify()
  }

  seekQuarter(quarter: number): void {
    if (!this.score) return
    if (!this.timeline) this.rebuildTimeline()
    if (!this.timeline) return

    const clampedQ = Math.max(
      this.timeline.rangeStartQuarter,
      Math.min(this.timeline.rangeEndQuarter, quarter)
    )
    const targetSec = this.quarterToContentSec(clampedQ)

    if (this.status === 'playing' && this.ctx) {
      this.stopActiveVoices()
      this.anchorAudioTime = this.ctx.currentTime - targetSec + 0.03
      this.resetIndicesToTime(targetSec, true)
    } else {
      this.pausedTimelineSec = targetSec
      if (this.status === 'stopped') {
        this.status = 'paused'
      }
      this.resetIndicesToTime(targetSec, true)
    }
    this.notify()
  }

  getSnapshot(): PlaybackSnapshot {
    if (!this.score || !this.timeline) {
      return {
        status: this.status,
        currentQuarter: 0,
        currentMeasure: 1,
        isCountIn: false,
        smplrStatus: this.smplrStatus
      }
    }

    if (this.status === 'stopped') {
      return {
        status: 'stopped',
        currentQuarter: this.timeline.rangeStartQuarter,
        currentMeasure: this.timeline.startMeasure,
        isCountIn: false,
        smplrStatus: this.smplrStatus
      }
    }

    const elapsedSec =
      this.status === 'playing' && this.ctx
        ? Math.max(0, this.ctx.currentTime - this.anchorAudioTime)
        : this.pausedTimelineSec

    if (elapsedSec < this.timeline.contentStartSec) {
      return {
        status: this.status,
        currentQuarter: this.timeline.rangeStartQuarter,
        currentMeasure: this.timeline.startMeasure,
        isCountIn: true,
        smplrStatus: this.smplrStatus
      }
    }

    const quarter = this.contentSecToQuarter(elapsedSec)
    const measure = this.findMeasureAtQuarter(quarter)
    return {
      status: this.status,
      currentQuarter: quarter,
      currentMeasure: measure,
      isCountIn: false,
      smplrStatus: this.smplrStatus
    }
  }

  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private refreshRoom() {
    this.clearRoom?.()
    if (this.ctx && this.masterGain && this.compressor) {
      this.clearRoom = connectRoom(
        this.ctx,
        this.masterGain,
        this.compressor,
        this.config.room ?? 'dry'
      )
    }
  }

  dispose(): void {
    this.clearRoom?.()
    this.clearRoom = undefined
    this.stop()
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined)
      this.ctx = null
    }
    this.listeners.clear()
  }

  private notify(): void {
    const snap = this.getSnapshot()
    this.lastBar = snap.currentMeasure
    this.lastCountIn = snap.isCountIn
    this.listeners.forEach((fn) => fn(snap))
  }

  private rebuildTimeline(): void {
    if (!this.score) return
    const lang = singingLanguage(this.config.soundMode)
    this.words = lang ? syllables(this.score, lang, this.config.verse) : undefined
    this.timeline = buildPlaybackTimeline(this.score, {
      tempoScale: this.config.tempoScale,
      startMeasure: this.config.startMeasure,
      endMeasure: this.config.endMeasure,
      countIn: this.config.countInEnabled
    })
  }

  private resetIndicesToTime(timelineSec: number, skipCountIn: boolean): void {
    this.nextCycle = undefined
    this.scheduleAnchor = this.anchorAudioTime
    if (!this.timeline) return
    const eps = 0.005
    this.nextCountInIdx = skipCountIn ? this.timeline.countInClicks.length : 0
    if (!skipCountIn) {
      while (
        this.nextCountInIdx < this.timeline.countInClicks.length &&
        this.timeline.countInClicks[this.nextCountInIdx].timeSec < timelineSec - eps
      ) {
        this.nextCountInIdx += 1
      }
    }

    this.nextNoteIdx = 0
    while (
      this.nextNoteIdx < this.timeline.events.length &&
      this.timeline.events[this.nextNoteIdx].startSec < timelineSec - eps
    ) {
      const event = this.timeline.events[this.nextNoteIdx]
      const remaining = event.startSec + event.durationSec - timelineSec
      if (this.status === 'playing' && remaining > eps) {
        this.scheduleNoteEvent(
          event.partId,
          event.soundingMidi,
          this.anchorAudioTime + timelineSec,
          remaining,
          event.noteId,
          event.durationSec
        )
      }
      this.nextNoteIdx += 1
    }

    this.nextMetroIdx = 0
    while (
      this.nextMetroIdx < this.timeline.metronomeClicks.length &&
      this.timeline.metronomeClicks[this.nextMetroIdx].timeSec < timelineSec - eps
    ) {
      this.nextMetroIdx += 1
    }
  }

  private quarterToContentSec(quarter: number): number {
    if (!this.timeline || !this.score) return 0
    const tl = this.timeline
    if (quarter <= tl.rangeStartQuarter + 1e-6) return tl.contentStartSec
    if (quarter >= tl.rangeEndQuarter - 1e-6) return tl.contentEndSec

    let runningSec = tl.contentStartSec
    const measures = this.score.measures.slice(tl.startMeasure - 1, tl.endMeasure)
    for (let i = 0; i < measures.length; i += 1) {
      const m = measures[i]
      const effBpm = m.tempoBpm * this.config.tempoScale
      const durSec = m.durationQuarters * (60 / effBpm)
      const endQ = m.startQuarter + m.durationQuarters
      if (quarter <= endQ + 1e-6) {
        return runningSec + Math.max(0, quarter - m.startQuarter) * (60 / effBpm)
      }
      runningSec += durSec
    }
    return tl.contentEndSec
  }

  private contentSecToQuarter(timelineSec: number): number {
    if (!this.timeline || !this.score) return 0
    const tl = this.timeline
    if (timelineSec <= tl.contentStartSec) return tl.rangeStartQuarter
    if (timelineSec >= tl.contentEndSec) return tl.rangeEndQuarter

    let runningSec = tl.contentStartSec
    const measures = this.score.measures.slice(tl.startMeasure - 1, tl.endMeasure)
    for (let i = 0; i < measures.length; i += 1) {
      const m = measures[i]
      const effBpm = m.tempoBpm * this.config.tempoScale
      const durSec = m.durationQuarters * (60 / effBpm)
      if (timelineSec <= runningSec + durSec + 1e-6) {
        const localSec = Math.max(0, timelineSec - runningSec)
        return m.startQuarter + localSec * (effBpm / 60)
      }
      runningSec += durSec
    }
    return tl.rangeEndQuarter
  }

  private findMeasureAtQuarter(quarter: number): number {
    if (!this.score || !this.timeline) return 1
    const measures = this.score.measures.slice(
      this.timeline.startMeasure - 1,
      this.timeline.endMeasure
    )
    for (let i = 0; i < measures.length; i += 1) {
      const m = measures[i]
      if (
        quarter >= m.startQuarter - 1e-5 &&
        quarter < m.startQuarter + m.durationQuarters - 1e-5
      ) {
        return m.measureNumber
      }
    }
    return this.timeline.endMeasure
  }

  private getEffectivePartGain(partId: string): number {
    const entries = Object.values(this.config.partMix)
    const anySolo = entries.some((m) => m.solo)
    const mix = this.config.partMix[partId] ?? {
      gain: 0.75,
      muted: false,
      solo: false,
      octaveShift: 0
    }
    if (mix.muted) return 0
    if (anySolo && !mix.solo) return 0
    return Math.max(0, Math.min(1.5, mix.gain))
  }

  private getOrCreatePartGain(partId: string): GainNode | null {
    if (!this.ctx || !this.masterGain) return null
    let node = this.partGainNodes.get(partId)
    if (!node) {
      node = this.ctx.createGain()
      node.gain.value = this.getEffectivePartGain(partId)
      node.connect(this.masterGain)
      this.partGainNodes.set(partId, node)
    }
    return node
  }

  private syncAllGainNodes(): void {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    if (this.score) {
      for (let i = 0; i < this.score.parts.length; i += 1) {
        const partId = this.score.parts[i].id
        const node = this.getOrCreatePartGain(partId)
        if (node) {
          node.gain.setTargetAtTime(this.getEffectivePartGain(partId), now, 0.015)
        }
      }
    }
    if (this.foregroundGain) {
      const fgGain = this.config.myPartId ? this.getEffectivePartGain(this.config.myPartId) : 0
      this.foregroundGain.gain.setTargetAtTime(fgGain, now, 0.015)
    }
  }

  private startSchedulerLoop(): void {
    this.stopSchedulerLoop()
    this.schedulerTick()
    this.schedulerTimer = window.setInterval(() => this.schedulerTick(), 25)
  }

  private stopSchedulerLoop(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer)
      this.schedulerTimer = null
    }
  }

  private stopActiveVoices(): void {
    this.activeVoices.forEach((v) => {
      try {
        v.stop()
      } catch {
        // Ignore
      }
    })
    this.activeVoices.clear()
    if (this.piano) {
      try {
        this.piano.stop()
      } catch {
        // Ignore
      }
    }
  }

  private schedulerTick(): void {
    if (this.status !== 'playing' || !this.ctx || !this.timeline) return

    const lookaheadSec = 0.25
    const now = this.ctx.currentTime
    if (this.nextCycle && now >= this.anchorAudioTime + this.timeline.contentEndSec) {
      const next = this.nextCycle
      this.timeline = next.timeline
      this.config.tempoScale = next.speed
      this.anchorAudioTime = next.anchor
      this.nextCycle = undefined
      this.onFasterLoop?.(next.speed)
      this.notify()
    }
    const tl = this.timeline
    const duration = tl.contentEndSec - tl.contentStartSec
    const looping = this.config.loopEnabled && duration > 0
    const elapsed = now - this.anchorAudioTime
    if (elapsed >= tl.contentEndSec) {
      if (looping) {
        const cycles = Math.floor((elapsed - tl.contentStartSec) / duration)
        this.anchorAudioTime += cycles * duration
        if (this.scheduleAnchor < this.anchorAudioTime - 1e-6) {
          this.resetIndicesToTime(tl.contentStartSec, true)
        }
      } else if (elapsed >= tl.contentEndSec + 0.12) {
        this.stop()
        return
      }
    }

    const snap = this.getSnapshot()
    if (snap.currentMeasure !== this.lastBar || snap.isCountIn !== this.lastCountIn) {
      this.notify()
    }

    // Queue the next downbeat before the audio clock crosses the boundary.
    const horizon = now + (looping ? Math.min(lookaheadSec, duration) : lookaheadSec)
    if (this.nextCycle) {
      this.scheduleUntil(now, horizon - this.scheduleAnchor, this.nextCycle.timeline)
      return
    }
    this.scheduleUntil(now, horizon - this.scheduleAnchor)
    if (looping && horizon >= this.scheduleAnchor + tl.contentEndSec) {
      if (this.onFasterLoop && this.score && this.config.tempoScale < 1) {
        const speed = Math.min(1, Math.round(this.config.tempoScale * 100 + 5) / 100)
        const timeline = buildPlaybackTimeline(this.score, {
          tempoScale: speed,
          startMeasure: this.config.startMeasure,
          endMeasure: this.config.endMeasure,
          countIn: this.config.countInEnabled
        })
        this.scheduleAnchor += tl.contentEndSec - timeline.contentStartSec
        this.nextCycle = { speed, timeline, anchor: this.scheduleAnchor }
      } else this.scheduleAnchor += duration
      this.nextMetroIdx = 0
      this.nextNoteIdx = 0
      this.scheduleUntil(now, horizon - this.scheduleAnchor, this.nextCycle?.timeline)
    }
  }

  private scheduleUntil(now: number, horizonTimelineSec: number, tl = this.timeline!): void {
    // 1. Schedule count-in clicks
    while (
      this.nextCountInIdx < tl.countInClicks.length &&
      tl.countInClicks[this.nextCountInIdx].timeSec <= horizonTimelineSec
    ) {
      const click = tl.countInClicks[this.nextCountInIdx]
      this.scheduleMetronomeClick(this.scheduleAnchor + click.timeSec, click.accent, true)
      this.nextCountInIdx += 1
    }

    // 2. Schedule measure metronome clicks
    while (
      this.nextMetroIdx < tl.metronomeClicks.length &&
      tl.metronomeClicks[this.nextMetroIdx].timeSec <= horizonTimelineSec
    ) {
      const click = tl.metronomeClicks[this.nextMetroIdx]
      if (this.config.metronomeEnabled) {
        this.scheduleMetronomeClick(this.scheduleAnchor + click.timeSec, click.accent, false)
      }
      this.nextMetroIdx += 1
    }

    // 3. Schedule musical notes
    while (
      this.nextNoteIdx < tl.events.length &&
      tl.events[this.nextNoteIdx].startSec <= horizonTimelineSec
    ) {
      const ev = tl.events[this.nextNoteIdx]
      const audioStart = this.scheduleAnchor + ev.startSec
      if (audioStart >= now - 0.04) {
        this.scheduleNoteEvent(
          ev.partId,
          ev.soundingMidi,
          Math.max(now, audioStart),
          ev.durationSec,
          ev.noteId
        )
      }
      this.nextNoteIdx += 1
    }
  }

  private scheduleNoteEvent(
    partId: string,
    baseMidi: number,
    when: number,
    durationSec: number,
    noteId: string,
    originalDuration = durationSec
  ): void {
    if (!this.ctx) return
    const mix = this.config.partMix[partId]
    const octaveShift = mix?.octaveShift ?? 0
    const midi = Math.max(24, Math.min(108, baseMidi + octaveShift * 12))
    const isMyPart = this.config.myPartId === partId
    const mode: SoundMode = this.config.soundMode

    // Use sampled SplendidGrandPiano for My Part when loaded and in piano/focus-piano mode
    if (
      isMyPart &&
      (mode === 'focus-piano' || mode === 'piano') &&
      this.piano &&
      this.smplrStatus === 'ready'
    ) {
      try {
        this.piano.start({
          note: midi,
          velocity: 96,
          time: when,
          duration: Math.max(0.08, durationSec)
        })
        return
      } catch {
        // Fall through cleanly to Web Audio synthesis
      }
    }

    const partGain = this.getOrCreatePartGain(partId)
    if (!partGain) return

    if (this.words) {
      const part = this.score?.parts.find((p) => p.id === partId)
      const text = this.words.get(noteId) ?? 'A'
      const prepared =
        this.score &&
        guideNote(this.score, this.config, partId, noteId, originalDuration, durationSec)
      const pcm =
        prepared ??
        sing(
          originalDuration > durationSec ? text.replace(/^[^AaEeIiOoUuV@RFY]+/, '') : text,
          midi,
          durationSec,
          (part?.name ?? '') + partId,
          noteId
        )
      const buffer = this.ctx.createBuffer(1, pcm.length, rate)
      buffer.getChannelData(0).set(pcm)
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      src.connect(partGain)
      src.start(when)
      this.trackVoice(src)
      return
    }
    this.triggerWebAudioNote(
      partGain,
      midi,
      when,
      durationSec,
      partSound(mode, isMyPart),
      partId
    )
  }

  private triggerWebAudioNote(
    dest: AudioNode,
    midi: number,
    when: number,
    durationSec: number,
    style: ReturnType<typeof partSound>,
    partId: string | null
  ): void {
    if (!this.ctx) return
    const ctx = this.ctx
    const freq = midiToHz(midi)
    const env = ctx.createGain()
    env.connect(dest)

    if (style !== 'piano' && style !== 'pure') {
      const part = this.score?.parts.find((p) => p.id === partId)
      const src = ctx.createBufferSource()
      src.buffer = vocalBuffer(ctx, voices(part, midi, style))
      src.loop = true
      src.connect(env)
      const contour = phrasing(durationSec, style)
      env.gain.setValueAtTime(0, when)
      for (const [t, gain] of contour.slice(1))
        env.gain.linearRampToValueAtTime(gain, when + t)
      src.start(when, when % src.buffer.duration)
      src.stop(when + contour[contour.length - 1][0])
      this.trackVoice(src, env)
      return
    }
    const releaseSec = style === 'piano' ? 0.1 : 0.045
    const endAt = when + Math.max(0.05, durationSec) + releaseSec

    if (style === 'pure') {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, when)

      env.gain.setValueAtTime(0.0001, when)
      env.gain.linearRampToValueAtTime(0.24, when + 0.015)
      env.gain.setValueAtTime(0.22, Math.max(when + 0.02, when + durationSec - 0.02))
      env.gain.exponentialRampToValueAtTime(0.0001, endAt)

      osc.connect(env)
      osc.start(when)
      osc.stop(endAt + 0.02)
      this.trackVoice(osc, env)
      return
    }

    if (style === 'piano') {
      const osc1 = ctx.createOscillator()
      const osc2 = ctx.createOscillator()
      osc1.type = 'triangle'
      osc2.type = 'sine'
      osc1.frequency.setValueAtTime(freq, when)
      osc2.frequency.setValueAtTime(freq * 2, when)

      const overtoneGain = ctx.createGain()
      overtoneGain.gain.value = 0.25

      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(Math.min(4800, freq * 6), when)
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(300, freq * 1.8),
        when + Math.min(0.6, durationSec + 0.1)
      )

      env.gain.setValueAtTime(0.0001, when)
      env.gain.linearRampToValueAtTime(0.32, when + 0.008)
      env.gain.exponentialRampToValueAtTime(0.16, when + Math.min(0.35, durationSec * 0.7))
      env.gain.exponentialRampToValueAtTime(0.0001, endAt)

      osc1.connect(filter)
      osc2.connect(overtoneGain)
      overtoneGain.connect(filter)
      filter.connect(env)

      osc1.start(when)
      osc2.start(when)
      osc1.stop(endAt + 0.02)
      osc2.stop(endAt + 0.02)

      this.trackVoice(osc1, env)
      this.trackVoice(osc2)
      return
    }
  }

  private trackVoice(osc: OscillatorNode | AudioBufferSourceNode, env?: GainNode): void {
    const voice: ActiveVoice = {
      stop: () => {
        try {
          osc.stop()
          osc.disconnect()
          env?.disconnect()
        } catch {
          // Ignore already stopped
        }
      }
    }
    this.activeVoices.add(voice)
    osc.onended = () => {
      this.activeVoices.delete(voice)
      try {
        osc.disconnect()
        env?.disconnect()
      } catch {
        // Ignore
      }
    }
  }

  private scheduleMetronomeClick(when: number, accent: boolean, isCountIn: boolean): void {
    if (!this.ctx || !this.metronomeGain) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    const env = ctx.createGain()

    const freq = isCountIn ? (accent ? 780 : 540) : accent ? 1240 : 840
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, when)

    env.gain.setValueAtTime(0.0001, when)
    env.gain.linearRampToValueAtTime(accent ? 0.55 : 0.32, when + 0.003)
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.042)

    osc.connect(env)
    env.connect(this.metronomeGain)
    osc.start(when)
    osc.stop(when + 0.05)
    this.trackVoice(osc, env)
  }
}
