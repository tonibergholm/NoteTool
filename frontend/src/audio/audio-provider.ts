import type { Room } from './room'
import type { LyricLanguage, NormalizedScore } from '@notetool/shared'

export type SoundMode =
  | `sing-${LyricLanguage}`
  | 'classical'
  | 'pop'
  | 'focus-piano'
  | 'piano'
  | 'choir'
  | 'ooh'
  | 'pure'

export type PlaybackStatus = 'stopped' | 'playing' | 'paused'

export interface PartMixSettings {
  gain: number // 0..1.5
  muted: boolean
  solo: boolean
  octaveShift: -1 | 0 | 1
}

export interface PlaybackConfig {
  tempoScale: number
  startMeasure: number
  endMeasure: number
  loopEnabled: boolean
  metronomeEnabled: boolean
  countInEnabled: boolean
  verse?: string
  room?: Room
  soundMode: SoundMode
  myPartId: string | null
  partMix: Record<string, PartMixSettings>
}

export interface PlaybackSnapshot {
  status: PlaybackStatus
  currentQuarter: number
  currentMeasure: number
  isCountIn: boolean
  smplrStatus: 'idle' | 'loading' | 'ready' | 'fallback'
}

export interface AudioProvider {
  unlock(): void
  loadScore(score: NormalizedScore): void
  updateConfig(partial: Partial<PlaybackConfig>): void
  play(score: NormalizedScore): Promise<void>
  pause(): void
  stop(): void
  seekQuarter(quarter: number): void
  getSnapshot(): PlaybackSnapshot
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void
  dispose(): void
}
