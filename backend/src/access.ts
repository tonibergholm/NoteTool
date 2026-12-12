import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { FastifyInstance, FastifyRequest } from 'fastify'

type Role = 'director' | 'singer'
const day = 86400
export function registerAccess(app: FastifyInstance, file: string, origin: string) {
  const keys: Record<string, Role> = JSON.parse(readFileSync(file, 'utf8'))
  const site = new URL(origin)
  const cookie = (token: string) =>
    'choir_session=' +
    token +
    '; Path=' +
    site.pathname.replace(/\/?$/, '/') +
    '; Secure; HttpOnly; SameSite=Lax; Max-Age=' +
    (token ? day : 0)
  const sessions = new Map<string, { role: Role; until: number }>()
  const token = (req: FastifyRequest) =>
    req.headers.cookie?.match(/(?:^|; *)choir_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? ''
  const role = (req: FastifyRequest) => {
    const session = sessions.get(token(req))
    return session && session.until > Date.now() ? session.role : null
  }
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0]
    if (!path.startsWith('/api/')) return
    reply.header('Cache-Control', 'private, no-store')
    if (req.method !== 'GET' && req.headers.origin !== site.origin)
      return reply.code(403).send({ error: 'Invalid origin.' })
    if (path === '/api/login' || path === '/api/access' || path === '/api/logout') return
    const current = role(req)
    if (!current) return reply.code(401).send({ error: 'Please sign in again.' })
    if (current === 'director') return
    if (
      req.method === 'GET' &&
      (path === '/api/songs' || /^\/api\/rehearsal\/[\w-]+$/.test(path))
    )
      return
    if (req.method === 'POST' && path === '/api/correction') return
    return reply.code(403).send({ error: 'Director access required.' })
  })
  app.get('/api/access', async (req) => ({ role: role(req) }))
  app.post('/api/login', { bodyLimit: 1024 }, async (req, reply) => {
    const code = (req.body as { code?: unknown })?.code
    const current =
      typeof code === 'string'
        ? keys[createHash('sha256').update(code.trim()).digest('hex')]
        : null
    if (current !== 'director' && current !== 'singer')
      return reply.code(401).send({ error: 'Tarkista kuoroavain.' })
    for (const [id, s] of sessions) if (s.until <= Date.now()) sessions.delete(id)
    sessions.delete(token(req))
    const id = randomBytes(32).toString('hex')
    sessions.set(id, { role: current, until: Date.now() + day * 1000 })
    reply.header('Set-Cookie', cookie(id))
    return { role: current }
  })
  app.post('/api/logout', async (req, reply) => {
    sessions.delete(token(req))
    reply.header('Set-Cookie', cookie(''))
    return { ok: true }
  })
}
