import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  extractMusicXmlFromBuffer,
  extractTempoFromAudiverisLogs,
  injectTempoIfMissing,
  mergeMusicXmlDocuments,
  normalizeChoirPartNames
} from '@notetool/shared'
import type {
  ExtractOptions,
  ExtractOutput,
  Extractor,
  ExtractorAvailability
} from './extractor.js'

interface WorkerSummary {
  ok: boolean
  engine?: string
  pageCount?: number
  processedPages?: string
  removeHighlighter?: boolean
  preprocessed?: boolean
  musicXmlFiles?: string[]
  warnings?: string[]
  durationMs?: number
}

function runCommandQuick(
  cmd: string,
  args: string[],
  timeoutMs = 8000
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve({ code: -1, stdout, stderr: `${stderr}\nCommand timed out` })
    }, timeoutMs)

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout, stderr })
    })
  })
}

export class AudiverisDockerExtractor implements Extractor {
  private readonly spool = process.env.OMR_WORK_DIR
  readonly name = this.spool ? 'audiveris-5.11.0-systemd' : 'audiveris-5.11.0-docker'
  private readonly image: string
  private readonly timeoutMs: number

  constructor(options: { image: string; timeoutMs: number }) {
    this.image = options.image
    this.timeoutMs = options.timeoutMs
  }

  async isAvailable(): Promise<ExtractorAvailability> {
    if (this.spool) {
      const available = await fs
        .stat('/run/notetool-omr.sock')
        .then((s) => s.isSocket())
        .catch(() => false)
      return {
        available,
        engine: this.name,
        reason: available ? undefined : 'The scanner service is unavailable.'
      }
    }
    const info = await runCommandQuick('docker', ['info', '--format', '{{.ServerVersion}}'])
    if (info.code !== 0) {
      return {
        available: false,
        engine: this.name,
        reason:
          'Docker daemon is not running. Start Docker Desktop on your Mac to enable PDF OMR scanning.'
      }
    }

    const inspect = await runCommandQuick('docker', ['image', 'inspect', this.image])
    if (inspect.code !== 0) {
      return {
        available: false,
        engine: this.name,
        reason: `OMR Docker image "${this.image}" is not built yet. Run "npm run omr:build" to build it.`
      }
    }

    return { available: true, engine: this.name }
  }

  async extract(
    pdfPath: string,
    options: ExtractOptions,
    onProgress?: (
      stage: string,
      progress: number,
      logLine?: string,
      stageLabel?: string
    ) => void
  ): Promise<ExtractOutput> {
    const availability = await this.isAvailable()
    if (!availability.available) {
      throw new Error(availability.reason ?? 'OMR Docker extractor is unavailable.')
    }

    const workDir = await fs.mkdtemp(path.join(this.spool ?? os.tmpdir(), 'notetool-omr-'))
    const containerInputPath = path.join(workDir, 'input.pdf')
    const hostOutDir = path.join(workDir, 'out')
    const logs: string[] = []
    let detectedTempoBpm: number | null = null
    const startedAt = Date.now()

    const pushLog = (line: string, stage = 'extracting', pct = 50, stageLabel?: string) => {
      const clean = line.trim()
      if (!clean) return
      if (detectedTempoBpm === null) {
        detectedTempoBpm = extractTempoFromAudiverisLogs([clean])
      }
      if (logs.length < 400) {
        logs.push(clean)
      }
      onProgress?.(stage, pct, clean, stageLabel)
    }

    try {
      await fs.mkdir(hostOutDir, { recursive: true })
      await fs.copyFile(pdfPath, containerInputPath)

      onProgress?.(
        'preprocessing',
        10,
        'Launching isolated OMR container...',
        'Starting isolated OMR worker...'
      )

      const args = [
        'run',
        '--rm',
        '--platform',
        'linux/amd64',
        '--network=none',
        '--memory=4g',
        '-e',
        'CHOIR_LANGUAGE=' + (options.language ?? 'eng'),
        '-e',
        'MAX_PAGES=' + String(options.maxPages ?? 20),
        '-v',
        `${workDir}:/work`,
        this.image,
        'python3',
        '/opt/omr/preprocess_and_omr.py',
        '--input',
        '/work/input.pdf',
        '--output-dir',
        '/work/out',
        '--pages',
        options.pageRange || 'all',
        '--remove-highlighter',
        options.removeHighlighter ? 'true' : 'false',
        '--dpi',
        String(options.dpi ?? 300),
        '--deskew',
        options.deskew === false ? 'false' : 'true'
      ]

      const exitCode = await new Promise<number>((resolve, reject) => {
        const bridge = [
          'deploy/scan.py',
          JSON.stringify({
            folder: path.basename(workDir),
            language: options.language ?? 'eng',
            limit: options.maxPages ?? 20,
            pages: options.pageRange || 'all',
            filter: String(!!options.removeHighlighter),
            dpi: options.dpi ?? 300,
            deskew: String(options.deskew !== false)
          })
        ]
        const child = spawn(this.spool ? 'python3' : 'docker', this.spool ? bridge : args, {
          signal: options.signal,
          stdio: ['ignore', 'pipe', 'pipe']
        })
        let timedOut = false
        let currentPct = 12
        let totalSelectedPages = 1
        let activeSheet = 0
        let completedSheets = 0
        let currentLabel = 'Preprocessing pages...'

        const timer = setTimeout(() => {
          timedOut = true
          child.kill('SIGKILL')
          reject(
            new Error(`OMR extraction timed out after ${Math.round(this.timeoutMs / 1000)}s.`)
          )
        }, this.timeoutMs)

        const handleChunk = (chunk: Buffer) => {
          const lines = chunk.toString('utf8').split(/\r?\n/)
          for (let i = 0; i < lines.length; i += 1) {
            const l = lines[i].trim()
            if (!l) continue

            let stage = 'extracting'
            if (l.startsWith('[preprocess]')) {
              stage = 'preprocessing'
              const pageMatch = l.match(/Page\s+(\d+)\/(\d+)/)
              if (pageMatch) {
                const idx = Number(pageMatch[1])
                totalSelectedPages = Math.max(1, Number(pageMatch[2]))
                currentPct = Math.round(12 + (idx / totalSelectedPages) * 14)
                currentLabel = `Removing highlighter & deskewing page ${idx} of ${totalSelectedPages}...`
              } else {
                currentPct = Math.max(currentPct, 14)
              }
            } else if (l.startsWith('[omr]')) {
              stage = 'extracting'
              currentPct = Math.max(currentPct, 28)
              currentLabel =
                totalSelectedPages > 1
                  ? `Running Audiveris OMR across ${totalSelectedPages} pages...`
                  : 'Running Audiveris OMR recognition...'
            } else if (l.startsWith('[audiveris]')) {
              stage = 'extracting'
              const stubEnd = l.match(/End of Stub#(\d+)/)
              if (stubEnd) {
                completedSheets = Math.max(completedSheets, Number(stubEnd[1]))
              }
              const sheetMatch = l.match(/\[cleaned#(\d+)\]/)
              if (sheetMatch) {
                activeSheet = Math.max(activeSheet, Number(sheetMatch[1]))
              }
              const progressUnits = Math.max(completedSheets, Math.max(0, activeSheet - 0.5))
              const omrPct = Math.round(
                28 + (progressUnits / Math.max(1, totalSelectedPages)) * 58
              )
              currentPct = Math.min(88, Math.max(currentPct, omrPct))
              if (activeSheet > 0) {
                currentLabel = `Transcribing page ${Math.min(activeSheet, totalSelectedPages)} of ${totalSelectedPages}...`
              }
            }
            pushLog(l, stage, currentPct, currentLabel)
          }
        }

        child.stdout.on('data', handleChunk)
        child.stderr.on('data', handleChunk)

        child.on('error', (err) => {
          clearTimeout(timer)
          reject(err)
        })
        child.on('close', (code) => {
          clearTimeout(timer)
          if (!timedOut) {
            resolve(code ?? -1)
          }
        })
      })

      if (exitCode !== 0) {
        const tail = logs.slice(-8).join('\n')
        throw new Error(`OMR worker failed (exit ${exitCode}):\n${tail}`)
      }

      const summaryPath = path.join(hostOutDir, 'summary.json')
      const summaryRaw = await fs.readFile(summaryPath, 'utf8')
      const summary = JSON.parse(summaryRaw) as WorkerSummary

      const containerFiles = summary.musicXmlFiles ?? []
      if (containerFiles.length === 0) {
        throw new Error('OMR finished without producing any MusicXML file.')
      }

      onProgress?.(
        'parsing',
        92,
        `Unpacking ${containerFiles.length} MusicXML file(s)...`,
        'Merging & normalizing MusicXML score...'
      )

      const unpackedXmls: string[] = []
      for (let i = 0; i < containerFiles.length; i += 1) {
        const containerFile = containerFiles[i]
        const root = this.spool ? '/work/' + path.basename(workDir) : '/work'
        const relative = path.relative(root + '/out', containerFile)
        if (relative.startsWith('..') || path.isAbsolute(relative))
          throw Error('Invalid scanner output path.')
        const hostMxlPath = path.join(hostOutDir, relative)
        const mxlBytes = await fs.readFile(hostMxlPath)
        const xmlText = await extractMusicXmlFromBuffer(mxlBytes, path.basename(hostMxlPath))
        unpackedXmls.push(xmlText)
      }

      const merged = mergeMusicXmlDocuments(unpackedXmls)
      const normalized = normalizeChoirPartNames(merged.xml)
      for (let i = 0; i < normalized.changes.length; i += 1) {
        logs.push(`[parts] Normalized ${normalized.changes[i]}`)
      }
      let finalXml = normalized.xml
      if (detectedTempoBpm !== null) {
        const tempoRes = injectTempoIfMissing(finalXml, detectedTempoBpm)
        if (tempoRes.injected) {
          finalXml = tempoRes.xml
          logs.push(`[tempo] Recovered tempo ${detectedTempoBpm} BPM from Audiveris logs`)
        }
      }
      const warnings = [...(summary.warnings ?? []), ...merged.warnings]
      if (unpackedXmls.length > 1) {
        warnings.push(
          `Audiveris split the score into ${unpackedXmls.length} sections; merged them sequentially into one score.`
        )
      }

      return {
        musicXml: finalXml,
        diagnostics: {
          engine: summary.engine ?? this.name,
          preprocessed: summary.preprocessed ?? true,
          language: options.language,
          removeHighlighter: summary.removeHighlighter ?? options.removeHighlighter,
          pageCount: summary.pageCount,
          processedPages: summary.processedPages,
          durationMs: summary.durationMs ?? Date.now() - startedAt,
          warnings,
          logs
        }
      }
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
