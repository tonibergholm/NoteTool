import type { EditPatch } from './patch.js'
import type { NormalizedScore } from './score.js'

export type JobStatus =
  'queued' | 'preprocessing' | 'extracting' | 'parsing' | 'done' | 'failed'

export const lyricLanguages = {
  eng: 'English',
  fin: 'Suomi',
  swe: 'Svenska',
  fra: 'Français',
  deu: 'Deutsch',
  ita: 'Italiano',
  spa: 'Español'
} as const
export type LyricLanguage = keyof typeof lyricLanguages
export interface ExtractionDiagnostics {
  language?: LyricLanguage
  engine: string
  preprocessed: boolean
  removeHighlighter: boolean
  pageCount?: number
  processedPages?: string
  durationMs?: number
  warnings: string[]
  logs: string[]
}

export interface ScoreJobRecord {
  libraryName?: string
  archived?: boolean
  edition?: Edition
  jobId: string
  sourceType: 'pdf' | 'musicxml' | 'sample'
  fileName: string
  status: JobStatus
  progress: number
  stageLabel: string
  error?: string
  createdAt: string
  updatedAt: string
  diagnostics: ExtractionDiagnostics
  patchCount: number
}

export interface ScoreResultPayload {
  revision?: string
  job: ScoreJobRecord
  musicXml: string
  score: NormalizedScore
  patches: EditPatch[]
}

export interface SampleSummary {
  id: string
  title: string
  subtitle: string
  partCount: number
  measureCount: number
}

export interface Edition {
  seriesId?: string
  title: string
  instruction: string
  partId: string
  passages: { name: string; start: number; end: number; speed: number }[]
  sourceId: string
  revision: string
}

export interface ChoirPlan {
  order: string[]
  date: string
  message: string
  version: number
}
export interface Correction {
  jobId: string
  partId: string
  bar: number
  text: string
  id: string
}
