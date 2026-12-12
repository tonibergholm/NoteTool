export type PitchStep = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'

export interface Pitch {
  step: PitchStep
  alter: number
  octave: number
}

export type ClefKind = 'treble' | 'treble-8vb' | 'bass' | 'alto'

export type NoteTypeName = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd'

export interface NormalizedNote {
  id: string
  partId: string
  measureNumber: number
  voice: string
  staff: number
  isRest: boolean
  isChord: boolean
  pitch?: Pitch
  writtenMidi?: number
  soundingMidi?: number
  startQuarter: number
  durationQuarters: number
  xmlDuration: number
  divisions: number
  type?: string
  dots: number
  accidental?: string
  tieStart: boolean
  tieStop: boolean
  verses?: { number: string; text: string; syllabic?: string }[]
  lyric?: string
  lyricSyllabic?: string
}

export interface MeasureTiming {
  printed?: string
  rehearsal?: string
  grouping?: number[]
  measureNumber: number
  startQuarter: number
  durationQuarters: number
  beats: number
  beatType: number
  tempoBpm: number
}

export interface NormalizedPart {
  id: string
  name: string
  abbreviation?: string
  defaultClef: ClefKind
  clefOctaveChange: number
  noteCount: number
  notes: NormalizedNote[]
}

export interface ScoreStats {
  partCount: number
  measureCount: number
  noteCount: number
  lyricCount: number
}

// Private, pre-rendered English guide. Each clip is a 22.05 kHz mono
// logarithmic PCM segment keyed by the first MusicXML ID in a tied chain.
export interface SingingGuide {
  hash: string
  tempoScale: number
  clips: Record<string, string>
}

export interface NormalizedScore {
  guide?: SingingGuide
  title: string
  composer?: string
  parts: NormalizedPart[]
  measures: MeasureTiming[]
  totalQuarters: number
  defaultTempoBpm: number
  stats: ScoreStats
}
