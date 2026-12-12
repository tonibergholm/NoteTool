import type { ExtractionDiagnostics } from '@notetool/shared'

export interface ExtractOptions {
  removeHighlighter: boolean
  pageRange: string
  deskew?: boolean
  dpi?: number
  language?: import('@notetool/shared').LyricLanguage
  signal?: AbortSignal
  maxPages?: number
}

export interface ExtractOutput {
  musicXml: string
  diagnostics: ExtractionDiagnostics
}

export interface ExtractorAvailability {
  available: boolean
  engine: string
  reason?: string
}

export interface Extractor {
  readonly name: string
  isAvailable(): Promise<ExtractorAvailability>
  extract(
    pdfPath: string,
    options: ExtractOptions,
    onProgress?: (
      stage: string,
      progress: number,
      logLine?: string,
      stageLabel?: string
    ) => void
  ): Promise<ExtractOutput>
}
