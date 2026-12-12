import { PDFDocument } from 'pdf-lib'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import {
  lyricLanguages,
  type LyricLanguage,
  generateId,
  type ScoreJobRecord
} from '@notetool/shared'
import type { AppConfig } from '../config.js'
import type { ExtractionQueue } from '../services/extraction-queue.js'
import type { JobStore } from '../storage/job-store.js'

interface UploadRoutesDeps {
  config: AppConfig
  store: JobStore
  queue: ExtractionQueue
}

const SAFE_PAGE_RANGE_RE = /^(all|\d+(-\d+)?(,\d+(-\d+)?)*)$/i

function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-'
}

function parseFieldBoolean(raw: unknown, fallback: boolean): boolean {
  if (typeof raw !== 'string') return fallback
  const v = raw.trim().toLowerCase()
  if (v === 'false' || v === '0' || v === 'no') return false
  if (v === 'true' || v === '1' || v === 'yes') return true
  return fallback
}

export async function registerUploadRoutes(
  app: FastifyInstance,
  deps: UploadRoutesDeps
): Promise<void> {
  const { config, store, queue } = deps

  const retrying = new Set<string>()
  app.post<{ Params: { id: string } }>('/api/jobs/:id/cancel', async (req, reply) => {
    if (!queue.cancel(req.params.id))
      return reply.code(409).send({ error: 'Scan is no longer active.' })
    return { ok: true }
  })
  app.post<{ Params: { id: string } }>('/api/jobs/:id/retry', async (req, reply) => {
    const id = req.params.id
    if (retrying.has(id)) return reply.code(409).send({ error: 'Already retrying.' })
    retrying.add(id)
    try {
      const job = await store.getJob(id)
      if (!job || job.sourceType !== 'pdf' || job.status !== 'failed')
        return reply.code(409).send({ error: 'Select a failed scan.' })
      const pdfPath = store.getUploadPath(id + '.pdf')
      if (!(await fs.stat(pdfPath).catch(() => null)))
        return reply.code(410).send({ error: 'Select the original PDF again.' })
      await store.updateJob({
        ...job,
        error: undefined,
        status: 'queued',
        progress: 0,
        stageLabel: 'Retry queued'
      })
      queue.enqueue({
        jobId: id,
        pdfPath,
        options: {
          language: job.diagnostics.language,
          maxPages: config.maxPages,
          removeHighlighter: job.diagnostics.removeHighlighter,
          pageRange: job.diagnostics.processedPages || 'all'
        }
      })
      return reply.code(202).send({ jobId: id })
    } finally {
      retrying.delete(id)
    }
  })
  app.post('/api/upload', async (request, reply) => {
    if (!request.isMultipart()) {
      return reply
        .status(400)
        .send({ error: 'Upload must use multipart/form-data with a PDF file.' })
    }

    const jobId = generateId('job')
    const pdfPath = store.getUploadPath(jobId + '.pdf')
    let queued = false
    try {
      let originalFileName = 'score.pdf'
      let fileCount = 0
      let photos: PDFDocument | undefined
      let bytes = 0
      const fieldValues: Record<string, string> = {}

      try {
        for await (const part of request.parts({
          limits: { files: config.maxPages, fileSize: config.maxUploadBytes }
        })) {
          if (part.type === 'file') {
            fileCount += 1
            if (part.fieldname === 'page' && (fileCount === 1 || photos)) {
              photos ??= await PDFDocument.create()
              const jpeg = await part.toBuffer()
              bytes += jpeg.length
              if (bytes > config.maxUploadBytes)
                return reply
                  .code(413)
                  .send({ error: 'Photo set exceeds upload size. Use fewer pages.' })
              const image = await photos.embedJpg(new Uint8Array(jpeg))
              const scale = 792 / Math.max(image.width, image.height)
              const { width, height } = image.scale(scale)
              const page = photos.addPage([width, height])
              page.drawImage(image, { x: 0, y: 0, width, height })
              continue
            }
            if (fileCount > 1) {
              return reply
                .status(400)
                .send({ error: 'Only one PDF file may be uploaded per request.' })
            }
            originalFileName = part.filename || originalFileName
            await pipeline(part.file, createWriteStream(pdfPath, { mode: 0o600, flags: 'wx' }))
            if (part.file.truncated)
              return reply.code(413).send({ error: 'PDF exceeds the configured size limit.' })
          } else {
            fieldValues[part.fieldname] =
              typeof part.value === 'string' ? part.value : String(part.value ?? '')
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed'
        const status = msg.toLowerCase().includes('limit') ? 413 : 400
        return reply.status(status).send({ error: msg })
      }

      if (!fileCount) {
        return reply.status(400).send({ error: 'No PDF file field provided.' })
      }

      if (photos) {
        const pdf = await photos.save()
        if (pdf.byteLength > config.maxUploadBytes)
          return reply.code(413).send({ error: 'Use fewer pages to fit the upload limit.' })
        await fs.writeFile(pdfPath, pdf, { mode: 0o600, flag: 'wx' })
        originalFileName = (fieldValues.title?.trim().slice(0, 100) || 'Photo score') + '.pdf'
      }
      const handle = await fs.open(pdfPath, 'r')
      const fileBuffer = Buffer.alloc(5)
      try {
        await handle.read(fileBuffer, 0, 5, 0)
      } finally {
        await handle.close()
      }
      if (!isPdfBuffer(fileBuffer)) {
        return reply.status(400).send({
          error: 'Uploaded file is not a valid PDF document (missing %PDF- signature).'
        })
      }

      const language = (fieldValues.language || 'eng') as LyricLanguage
      if (!Object.prototype.hasOwnProperty.call(lyricLanguages, language))
        return reply.code(400).send({ error: 'Choose a supported lyric language.' })
      const removeHighlighter = parseFieldBoolean(fieldValues.removeHighlighter, true)
      const rawPageRange = (fieldValues.pageRange ?? 'all').trim() || 'all'
      if (
        !SAFE_PAGE_RANGE_RE.test(rawPageRange) ||
        (rawPageRange.toLowerCase() !== 'all' &&
          rawPageRange.split(',').some((range) => {
            const [a, b = a] = range.split('-').map(Number)
            return a < 1 || b < a || b > (photos?.getPageCount() ?? config.maxPages)
          }))
      ) {
        return reply.status(400).send({
          error: 'Invalid pageRange format. Use "all", "1", or "1-4".'
        })
      }

      const safeFileName = path.basename(originalFileName)
      const now = new Date().toISOString()
      const record: ScoreJobRecord = {
        jobId,
        sourceType: 'pdf',
        fileName: safeFileName,
        status: 'queued',
        progress: 5,
        stageLabel: 'Queued for OMR extraction...',
        createdAt: now,
        updatedAt: now,
        diagnostics: {
          engine: 'audiveris-5.11.0-docker',
          preprocessed: true,
          language,
          removeHighlighter,
          processedPages: rawPageRange,
          warnings: [],
          logs: [
            `Queued ${safeFileName} (pages: ${rawPageRange}, removeHighlighter: ${removeHighlighter})`
          ]
        },
        patchCount: 0
      }

      await store.createJob(record)
      queued = true
      queue.enqueue({
        jobId,
        pdfPath,
        options: {
          language,
          removeHighlighter,
          maxPages: config.maxPages,
          pageRange: rawPageRange
        }
      })

      return reply.status(202).send({
        jobId,
        status: record.status
      })
    } finally {
      if (!queued) await fs.unlink(pdfPath).catch(() => undefined)
    }
  })
}
