import fs from 'node:fs/promises'
import { parseMusicXml, type JobStatus, type ScoreJobRecord } from '@notetool/shared'
import type { ExtractOptions, Extractor } from '../extractors/extractor.js'
import type { JobStore } from '../storage/job-store.js'

interface QueuedTask {
  jobId: string
  pdfPath: string
  options: ExtractOptions
}

export class ExtractionQueue {
  private readonly queue: QueuedTask[] = []
  private running = false
  private readonly store: JobStore
  private readonly extractor: Extractor

  constructor(store: JobStore, extractor: Extractor) {
    this.store = store
    this.extractor = extractor
  }

  private controllers = new Map<string, AbortController>()
  cancel(id: string) {
    const controller = this.controllers.get(id)
    controller?.abort()
    return !!controller
  }
  enqueue(task: QueuedTask): void {
    const controller = new AbortController()
    this.controllers.set(task.jobId, controller)
    task.options.signal = controller.signal
    this.queue.push(task)
    void this.drain()
  }

  private async drain(): Promise<void> {
    if (this.running) return
    this.running = true

    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!
        try {
          await this.processTask(next)
        } catch (error) {
          console.error('Could not persist extraction', next.jobId, error)
        } finally {
          this.controllers.delete(next.jobId)
        }
      }
    } finally {
      this.running = false
    }
  }

  private async processTask(task: QueuedTask): Promise<void> {
    const job = await this.store.getJob(task.jobId)
    if (!job) return

    let writeChain = Promise.resolve()

    const queueUpdate = (
      status: JobStatus,
      progress: number,
      stageLabel: string,
      logLine?: string
    ) => {
      if (logLine && job.diagnostics.logs.length < 400) {
        job.diagnostics.logs.push(logLine)
      }
      job.status = status
      job.progress = progress
      job.stageLabel = stageLabel
      const snapshot: ScoreJobRecord = {
        ...job,
        diagnostics: {
          ...job.diagnostics,
          warnings: [...job.diagnostics.warnings],
          logs: [...job.diagnostics.logs]
        }
      }
      writeChain = writeChain.then(() => this.store.updateJob(snapshot)).catch(() => undefined)
    }

    try {
      task.options.signal?.throwIfAborted()
      queueUpdate('preprocessing', 10, 'Preparing PDF for optical recognition...')
      await writeChain

      const output = await this.extractor.extract(
        task.pdfPath,
        task.options,
        (stage, pct, logLine, customLabel) => {
          const mappedStatus: JobStatus =
            stage === 'preprocessing'
              ? 'preprocessing'
              : stage === 'parsing'
                ? 'parsing'
                : 'extracting'
          const label =
            customLabel ??
            (mappedStatus === 'preprocessing'
              ? 'Removing highlighter & deskewing pages...'
              : mappedStatus === 'parsing'
                ? 'Normalizing MusicXML score...'
                : 'Running Audiveris OMR recognition...')
          queueUpdate(mappedStatus, pct, label, logLine)
        }
      )

      await writeChain
      task.options.signal?.throwIfAborted()
      const { annotatedXml, score } = parseMusicXml(output.musicXml)
      await this.store.saveBaseXml(task.jobId, annotatedXml)

      job.status = 'done'
      job.progress = 100
      job.stageLabel = `Done — ${score.stats.partCount} parts, ${score.stats.measureCount} measures`
      job.diagnostics = output.diagnostics
      if (score.stats.partCount === 0 || score.stats.noteCount === 0) {
        job.diagnostics.warnings.push(
          'OMR recognized very few notes. Try adjusting page range or verifying scan clarity.'
        )
      }
      await this.store.updateJob(job)
    } catch (error) {
      await writeChain
      const message = error instanceof Error ? error.message : 'Unknown OMR extraction failure'
      job.status = 'failed'
      job.progress = 100
      job.stageLabel = task.options.signal?.aborted ? 'Scan cancelled' : 'Extraction failed'
      job.error = task.options.signal?.aborted ? 'Scan cancelled. You can retry.' : message
      job.diagnostics.logs.push(`[error] ${message}`)
      await this.store.updateJob(job)
    } finally {
      // Failed scans are retryable during the recovery window.
      if (job.status === 'done') await fs.unlink(task.pdfPath).catch(() => undefined)
    }
  }
}
