import path from 'node:path'
import { registerAccess } from './access.js'
import fs from 'node:fs'
import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import { loadConfig, type AppConfig } from './config.js'
import { AudiverisDockerExtractor } from './extractors/audiveris-docker.js'
import type { Extractor } from './extractors/extractor.js'
import { registerScoreRoutes } from './routes/scores.js'
import { registerUploadRoutes } from './routes/upload.js'
import { ExtractionQueue } from './services/extraction-queue.js'
import { JobStore } from './storage/job-store.js'

export interface BuildAppOptions {
  config?: Partial<AppConfig>
  extractor?: Extractor
  logger?: boolean
}

export async function buildApp(options: BuildAppOptions = {}): Promise<{
  app: FastifyInstance
  config: AppConfig
  store: JobStore
}> {
  const config = loadConfig(options.config)
  const store = new JobStore(config.dataDir)
  await store.init()
  await store.recoverImports(config.jobTtlMs)
  await store.cleanupExpired(config.jobTtlMs)

  const extractor =
    options.extractor ??
    new AudiverisDockerExtractor({
      image: config.omrDockerImage,
      timeoutMs: config.omrTimeoutMs
    })

  const queue = new ExtractionQueue(store, extractor)

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 10 * 1024 * 1024
  })

  await app.register(cors, {
    origin: false
  })

  // Only the preparation host may access drafts, uploads, reports and editing.
  if (process.env.CHOIR_KEYS)
    registerAccess(
      app,
      process.env.CHOIR_KEYS,
      process.env.CHOIR_ORIGIN ?? '',
      path.join(config.dataDir, 'singers.json')
    )
  else
    app.addHook('onRequest', async (req, reply) => {
      if (!req.url.startsWith('/api/')) return
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)
      const path = req.url.split('?')[0]
      const host = req.headers.host || ''
      const localHost = /^(localhost|127[.]0[.]0[.]1|\[::1\])(:\d+)?$/i.test(host)
      if (
        req.headers.origin &&
        !['http://' + host, 'https://' + host].includes(req.headers.origin)
      )
        return reply.code(403).send({ error: 'Open the app and API on the same host.' })
      if (local && localHost && !req.headers['x-forwarded-for']) return
      if (
        req.method === 'GET' &&
        (path === '/api/songs' || path.startsWith('/api/rehearsal/'))
      )
        return
      if (req.method === 'POST' && path === '/api/correction') return
      return reply
        .code(403)
        .send({ error: 'Use localhost on the preparation Mac for the editor.' })
    })

  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: 1
    }
  })

  await registerScoreRoutes(app, { config, store, extractor })
  await registerUploadRoutes(app, { config, store, queue })

  // Serve built frontend bundle when available (handy for LAN tablet hosting)
  if (fs.existsSync(config.frontendDistDir)) {
    await app.register(fastifyStatic, {
      root: config.frontendDistDir,
      prefix: '/'
    })
  }

  return { app, config, store }
}
