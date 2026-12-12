import { networkInterfaces } from 'node:os'
import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import {
  applyPatches,
  extractMusicXmlFromBuffer,
  generateId,
  parseMusicXml,
  type Edition,
  type ChoirPlan,
  type Correction,
  type EditPatch,
  type NewEditPatch,
  type ScoreJobRecord,
  type ScoreResultPayload
} from '@notetool/shared'
import type { AppConfig } from '../config.js'
import type { Extractor } from '../extractors/extractor.js'
import { listSamples, loadSampleById } from '../services/samples.js'
import type { JobStore } from '../storage/job-store.js'

interface ScoreRoutesDeps {
  config: AppConfig
  store: JobStore
  extractor: Extractor
}

function revision(patches: EditPatch[]) {
  return createHash('sha256').update(JSON.stringify(patches)).digest('hex')
}

// The base is immutable. Keep only the most recent validated projection per store.
const checkpoint = new WeakMap<JobStore, ScoreResultPayload>()

async function buildJobResultPayload(
  store: JobStore,
  jobId: string
): Promise<ScoreResultPayload | null> {
  const job = await store.getJob(jobId)
  if (!job) return null
  const baseXml = await store.getBaseXml(jobId)
  if (!baseXml) return null
  const patches = await store.getPatches(jobId)
  const key = revision(patches)
  const cached = checkpoint.get(store)
  if (cached?.job.jobId === jobId && cached.revision === key) return cached
  const applied = applyPatches(baseXml, patches)
  if (!applied.ok) {
    throw new Error(`Stored patch replay failed: ${applied.error}`)
  }
  if (job.edition && !patches.length) {
    applied.score.guide = await store.getGuide(
      jobId,
      createHash('sha256').update(baseXml).digest('hex')
    )
  }
  const result = {
    revision: key,
    job: { ...job, patchCount: patches.length },
    musicXml: applied.xml,
    score: applied.score,
    patches
  }
  checkpoint.set(store, result)
  return result
}

function sanitizeDownloadName(name: string): string {
  const stem = name
    .replace(/\.(pdf|musicxml|xml|mxl)$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${stem || 'score'}.musicxml`
}

export async function registerScoreRoutes(
  app: FastifyInstance,
  deps: ScoreRoutesDeps
): Promise<void> {
  const { config, store, extractor } = deps

  app.get('/api/limits', async () => ({
    pages: config.maxPages,
    megabytes: Math.floor(config.maxUploadBytes / 1048576)
  }))
  app.get('/api/health', async () => {
    const omr = await extractor.isAvailable()
    return {
      ok: true,
      omr
    }
  })

  app.get<{ Params: { id: string } }>('/api/rehearsal/:id', async (request, reply) => {
    const id = request.params.id
    const edition = (await store.listJobs()).find(
      (job) => !job.archived && job.edition && (id === 'latest' || job.jobId === id)
    )
    if (!edition) return reply.code(404).send({ error: 'Edition unavailable.' })
    return buildJobResultPayload(store, edition.jobId)
  })

  app.get('/api/jobs', async () => {
    const allJobs = await store.listJobs()
    const jobs = allJobs.filter((j) => j.sourceType !== 'sample')
    return { jobs }
  })

  app.get('/api/samples', async () => {
    const samples = await listSamples(config.samplesDir)
    return { samples }
  })

  app.get<{ Params: { id: string } }>('/api/samples/:id', async (request, reply) => {
    const loaded = await loadSampleById(config.samplesDir, request.params.id)
    if (!loaded) {
      return reply.status(404).send({ error: 'Sample not found.' })
    }
    return {
      sample: loaded.summary,
      musicXml: loaded.annotatedXml,
      score: loaded.score
    }
  })

  app.post<{ Params: { id: string } }>('/api/samples/:id/open', async (request, reply) => {
    const loaded = await loadSampleById(config.samplesDir, request.params.id)
    if (!loaded) {
      return reply.status(404).send({ error: 'Sample not found.' })
    }
    const now = new Date().toISOString()
    const jobId = generateId('job')
    const record: ScoreJobRecord = {
      jobId,
      sourceType: 'sample',
      fileName: loaded.fileName,
      status: 'done',
      progress: 100,
      stageLabel: `Loaded sample (${loaded.score.stats.partCount} parts)`,
      createdAt: now,
      updatedAt: now,
      diagnostics: {
        engine: 'builtin-sample',
        preprocessed: false,
        removeHighlighter: false,
        warnings: [],
        logs: [`Loaded built-in fixture ${loaded.fileName}`]
      },
      patchCount: 0
    }

    await store.createJob(record, loaded.annotatedXml)
    const payload = await buildJobResultPayload(store, jobId)
    return reply.send(payload)
  })

  app.post('/api/import', async (request, reply) => {
    try {
      let fileName = 'imported.musicxml'
      let rawBuffer: Buffer

      if (request.isMultipart()) {
        const file = await request.file()
        if (!file) {
          return reply.status(400).send({ error: 'No MusicXML/MXL file uploaded.' })
        }
        fileName = file.filename || fileName
        rawBuffer = await file.toBuffer()
      } else {
        const body = (request.body ?? {}) as {
          fileName?: string
          musicXml?: string
        }
        if (!body.musicXml || typeof body.musicXml !== 'string') {
          return reply.status(400).send({ error: 'Missing musicXml payload.' })
        }
        fileName = body.fileName || fileName
        rawBuffer = Buffer.from(body.musicXml, 'utf8')
      }

      const xmlText = await extractMusicXmlFromBuffer(rawBuffer, fileName)
      const { annotatedXml, score } = parseMusicXml(xmlText)
      const now = new Date().toISOString()
      const jobId = generateId('job')

      const record: ScoreJobRecord = {
        jobId,
        sourceType: 'musicxml',
        fileName,
        status: 'done',
        progress: 100,
        stageLabel: `Imported ${score.stats.partCount} parts, ${score.stats.measureCount} measures`,
        createdAt: now,
        updatedAt: now,
        diagnostics: {
          engine: 'musicxml-import',
          preprocessed: false,
          removeHighlighter: false,
          warnings: [],
          logs: [
            `Imported ${fileName}: ${score.stats.partCount} parts, ${score.stats.measureCount} measures, ${score.stats.noteCount} notes.`
          ]
        },
        patchCount: 0
      }

      await store.createJob(record, annotatedXml)
      const payload = await buildJobResultPayload(store, jobId)
      return reply.status(201).send(payload)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Invalid MusicXML file.'
      return reply.status(400).send({ error: msg })
    }
  })

  app.get<{ Params: { id: string } }>('/api/jobs/:id', async (request, reply) => {
    const job = await store.getJob(request.params.id)
    if (!job) {
      return reply.status(404).send({ error: 'Job not found.' })
    }
    return job
  })

  app.get<{ Params: { id: string } }>('/api/jobs/:id/result', async (request, reply) => {
    const job = await store.getJob(request.params.id)
    if (!job) {
      return reply.status(404).send({ error: 'Job not found.' })
    }
    if (job.status !== 'done') {
      return reply.status(409).send({
        error: job.error || `Job is currently in status "${job.status}".`,
        job
      })
    }
    const payload = await buildJobResultPayload(store, job.jobId)
    if (!payload) {
      return reply.status(404).send({ error: 'Job result XML is missing.' })
    }
    return payload
  })

  // Serialize mutations in this single-host process, including the version check.
  let writer: Promise<unknown> = Promise.resolve()
  function serialize<T>(operation: () => Promise<T>) {
    const next = writer.then(operation)
    writer = next.catch(() => undefined)
    return next
  }

  const getPlan = () =>
    store.readLibrary<ChoirPlan>('plan', { order: [], date: '', message: '', version: 0 })
  const getReports = () => store.readLibrary<Correction[]>('reports', [])
  app.get('/api/tablet', async () => {
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && !a.internal && a.family === 'IPv4')
    const ip = addresses.find((a) => a!.address.startsWith('192.168.')) ?? addresses[0]
    return {
      origin:
        process.env.CHOIR_ORIGIN || (ip ? 'http://' + ip.address + ':' + config.port : '')
    }
  })
  app.get('/api/songs', async () => {
    const plan = await getPlan()
    const jobs = (await store.listJobs()).filter((j) => j.edition && !j.archived)
    return {
      jobs,
      plan: { ...plan, order: plan.order.filter((id) => jobs.some((j) => j.jobId === id)) }
    }
  })
  app.put<{ Body: ChoirPlan }>('/api/plan', async (req, reply) =>
    serialize(async () => {
      const plan = await getPlan()
      const data = req.body
      if (!data || data.version !== plan.version)
        return reply.code(409).send({ error: 'Reopen the library to load the latest plan.' })
      const jobs = await store.listJobs()
      if (
        !Array.isArray(data.order) ||
        new Set(data.order).size !== data.order.length ||
        data.order.some(
          (id) => !jobs.some((j) => j.jobId === id && !j.archived && j.edition)
        ) ||
        typeof data.message !== 'string' ||
        data.message.length > 600 ||
        typeof data.date !== 'string' ||
        data.date.length > 30
      )
        return reply.code(400).send({ error: 'Check the order, date and message.' })
      const next = {
        date: data.date,
        message: data.message,
        order: data.order,
        version: plan.version + 1
      }
      await store.saveLibrary('plan', next)
      return next
    })
  )
  app.patch<{ Params: { id: string }; Body: { name?: string; archived?: boolean } }>(
    '/api/jobs/:id/library',
    async (req, reply) =>
      serialize(async () => {
        const job = await store.getJob(req.params.id)
        if (!job || job.status !== 'done')
          return reply.code(404).send({ error: 'Song unavailable.' })
        const { name, archived } = req.body || {}
        if (name !== undefined) {
          if (typeof name !== 'string' || !name.trim() || name.length > 100)
            return reply.code(400).send({ error: 'Use 1–100 characters.' })
          job.libraryName = name.trim()
        }
        if (typeof archived === 'boolean') job.archived = archived
        await store.updateJob(job)
        checkpoint.delete(store)
        return job
      })
  )
  app.get('/api/reports', getReports)
  app.delete<{ Params: { id: string } }>('/api/reports/:id', async (req) =>
    serialize(async () => {
      const remaining = (await getReports()).filter((r) => r.id !== req.params.id)
      await store.saveLibrary('reports', remaining)
      return remaining
    })
  )
  app.post<{ Body: Correction }>('/api/correction', async (req, reply) =>
    serialize(async () => {
      const { jobId, partId, bar, text } = req.body || {}
      const job = await store.getJob(jobId)
      const result =
        job?.edition && !job.archived ? await buildJobResultPayload(store, jobId) : null
      if (
        !result ||
        !result.score.parts.some((p) => p.id === partId) ||
        !Number.isInteger(bar) ||
        bar < 1 ||
        bar > result.score.measures.length ||
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > 500
      )
        return reply.code(400).send({ error: 'Check the song, part, bar and message.' })
      const reports = await getReports()
      await store.saveLibrary('reports', [
        { id: generateId('report'), jobId, bar, partId, text: text.trim() },
        ...reports
      ])
      return { ok: true }
    })
  )

  app.post<{
    Params: { id: string }
    Body: Edition & { reviewed?: boolean; previousId?: string }
  }>('/api/jobs/:id/edition', async (request, reply) =>
    serialize(async () => {
      const current = await buildJobResultPayload(store, request.params.id)
      if (!current || current.job.edition)
        return reply.code(409).send({ error: 'Open an editable draft.' })
      const data = request.body
      if (!data || request.headers['if-match'] !== current.revision) {
        return reply
          .code(409)
          .send({ error: 'The score changed. Reopen it before preparing an edition.' })
      }
      // A reimport can continue an existing song without losing its actual draft ID.
      const editions = (await store.listJobs()).filter((j) => j.edition)
      const sibling = editions.find((j) => j.edition?.sourceId === current.job.jobId)?.edition
      const previous = data.previousId
        ? editions.find((j) => !j.archived && j.jobId === data.previousId)?.edition
        : undefined
      const seriesId =
        sibling?.seriesId ?? previous?.seriesId ?? previous?.sourceId ?? current.job.jobId
      if (
        data.previousId &&
        (!previous ||
          (sibling &&
            (sibling.seriesId ?? sibling.sourceId) !==
              (previous.seriesId ?? previous.sourceId)))
      ) {
        return reply.code(409).send({
          error:
            'That edition is unavailable or belongs to a different song. Reopen Songs and check your selection.'
        })
      }
      const { title, instruction, partId, passages } = data
      if (
        data.reviewed !== true ||
        typeof title !== 'string' ||
        !title.trim() ||
        title.length > 100 ||
        typeof instruction !== 'string' ||
        instruction.length > 600 ||
        !current.score.parts.some((p) => p.id === partId) ||
        !Array.isArray(passages) ||
        passages.length > 50 ||
        passages.some(
          (item) =>
            !item ||
            typeof item.name !== 'string' ||
            !item.name.trim() ||
            item.name.length > 60 ||
            !Number.isInteger(item.start) ||
            !Number.isInteger(item.end) ||
            item.start < 1 ||
            item.end < item.start ||
            item.end > current.score.measures.length ||
            !Number.isFinite(item.speed) ||
            item.speed < 0.5 ||
            item.speed > 2
        )
      ) {
        return reply.code(400).send({
          error: 'Check the title, review confirmation, voice and practice ranges.'
        })
      }
      const now = new Date().toISOString()
      const job: ScoreJobRecord = {
        jobId: generateId('edition'),
        status: 'done',
        sourceType: 'musicxml',
        createdAt: now,
        updatedAt: now,
        progress: 100,
        patchCount: 0,
        stageLabel: 'Read-only rehearsal edition',
        fileName: title.trim() + '.musicxml',
        edition: {
          seriesId,
          title: title.trim(),
          instruction: instruction.trim(),
          partId,
          passages: passages.map(({ name, start, end, speed }) => ({
            name,
            start,
            end,
            speed
          })),
          sourceId: current.job.jobId,
          revision: current.revision!
        },
        diagnostics: {
          language: current.job.diagnostics.language,
          engine: 'rehearsal-edition',
          preprocessed: false,
          removeHighlighter: false,
          warnings: current.job.diagnostics.warnings,
          logs: []
        }
      }
      await store.createJob(job, current.musicXml)
      return reply
        .code(201)
        .send({ job, score: current.score, musicXml: current.musicXml, patches: [] })
    })
  )

  app.route<{ Params: { id: string }; Body: NewEditPatch }>({
    method: 'POST',
    url: '/api/jobs/:id/patch',
    handler: mutate
  })
  app.delete<{ Params: { id: string }; Body: NewEditPatch }>(
    '/api/jobs/:id/patches/last',
    mutate
  )

  function mutate(
    request: import('fastify').FastifyRequest<{ Params: { id: string }; Body: NewEditPatch }>,
    reply: import('fastify').FastifyReply
  ) {
    return serialize(async () => {
      const current = await buildJobResultPayload(store, request.params.id)
      if (!current) return reply.code(404).send({ error: 'Completed job not found.' })
      if (current.job.edition)
        return reply.code(409).send({ error: 'This edition is read only.' })
      const expected = request.headers['if-match']
      if (expected !== undefined && expected !== current.revision) {
        return reply
          .code(409)
          .send({ error: 'This score changed on another device. Reopen it before editing.' })
      }

      const undo = request.method === 'DELETE'
      const incoming = request.body
      if (
        !undo &&
        (!incoming ||
          ![
            'update_pitch',
            'update_duration',
            'update_lyric',
            'reassign_part',
            'rename_part',
            'set_meter',
            'set_tempo'
          ].includes(incoming.type) ||
          (incoming.type === 'rename_part'
            ? !incoming.partId || !incoming.name
            : incoming.type === 'set_tempo'
              ? !Number.isFinite(incoming.tempoBpm)
              : incoming.type !== 'set_meter' && !incoming.noteId))
      ) {
        return reply.code(400).send({ error: 'Invalid EditPatch body.' })
      }
      const changes: EditPatch[] = undo
        ? []
        : [
            {
              ...incoming,
              id: generateId('patch'),
              createdAt: new Date().toISOString()
            }
          ]
      const patches = undo ? current.patches.slice(0, -1) : [...current.patches, ...changes]
      const base = undo ? await store.getBaseXml(current.job.jobId) : current.musicXml
      if (!base) return reply.code(404).send({ error: 'Missing score.' })
      const applied = applyPatches(base, undo ? patches : changes)
      if (!applied.ok) return reply.code(422).send(applied)
      const job = {
        ...current.job,
        patchCount: patches.length,
        updatedAt: new Date().toISOString()
      }
      await store.savePatches(job.jobId, patches)
      await store.updateJob(job)
      const next = {
        job,
        patches,
        revision: revision(patches),
        score: applied.score,
        musicXml: applied.xml
      }
      checkpoint.set(store, next)
      return reply.send(next)
    })
  }

  app.get<{ Params: { id: string } }>('/api/jobs/:id/musicxml', async (request, reply) => {
    const payload = await buildJobResultPayload(store, request.params.id)
    if (!payload) {
      return reply.status(404).send({ error: 'Job not found.' })
    }
    const downloadName = sanitizeDownloadName(payload.job.fileName)
    return reply
      .header('Content-Type', 'application/vnd.recordare.musicxml+xml; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${downloadName}"`)
      .send(payload.musicXml)
  })
}
