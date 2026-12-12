import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import type { FastifyInstance, FastifyRequest } from 'fastify'

type Singer = { id: string; name: string; createdAt: string; digest: string }
const hash = (code: string) => createHash('sha256').update(code.trim()).digest('hex')
type Role = 'director' | 'singer'
const day = 86400
export function registerAccess(
  app: FastifyInstance,
  file: string,
  origin: string,
  singerFile: string
) {
  const keys: Record<string, Role> = JSON.parse(readFileSync(file, 'utf8'))
  let singers: Singer[] = existsSync(singerFile)
    ? JSON.parse(readFileSync(singerFile, 'utf8'))
    : []
  const roster = () => singers.map(({ id, name, createdAt }) => ({ id, name, createdAt }))
  // Mutations are synchronous so simultaneous director requests cannot lose changes.
  function commit(next: Singer[]) {
    const tmp = singerFile + '.' + randomUUID()
    writeFileSync(tmp, JSON.stringify(next), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, singerFile)
    singers = next
  }
  const site = new URL(origin)
  const cookie = (token: string) =>
    'choir_session=' +
    token +
    '; Path=' +
    site.pathname.replace(/\/?$/, '/') +
    '; Secure; HttpOnly; SameSite=Lax; Max-Age=' +
    (token ? day : 0)
  const sessions = new Map<string, { role: Role; until: number; singerId?: string }>()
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
    const digest = typeof code === 'string' ? hash(code) : ''
    const member = singers.find((s) => s.digest === digest)
    const current = member ? 'singer' : keys[digest]
    if (current !== 'director' && current !== 'singer')
      return reply.code(401).send({ error: 'Tarkista kuoroavain.' })
    for (const [id, s] of sessions) if (s.until <= Date.now()) sessions.delete(id)
    sessions.delete(token(req))
    const id = randomBytes(32).toString('hex')
    sessions.set(id, { singerId: member?.id, role: current, until: Date.now() + day * 1000 })
    reply.header('Set-Cookie', cookie(id))
    return { role: current }
  })
  app.get('/api/singers', async () => roster())
  app.post('/api/singers', { bodyLimit: 1024 }, async (req, reply) => {
    const value = (req.body as { name?: unknown })?.name
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name || name.length > 60)
      return reply.code(400).send({ error: 'Enter a name of up to 60 characters.' })
    if (singers.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      return reply
        .code(409)
        .send({ error: 'That name is in use. Add a section or an initial.' })
    const code = randomBytes(18).toString('base64url')
    const member = {
      id: randomUUID(),
      name,
      createdAt: new Date().toISOString(),
      digest: hash(code)
    }
    commit([...singers, member])
    return reply.code(201).send({ code, members: roster() })
  })
  app.delete<{ Params: { id: string } }>('/api/singers/:id', async (req, reply) => {
    const id = req.params.id
    if (!singers.some((s) => s.id === id))
      return reply
        .code(404)
        .send({ error: 'This key has already been removed. Reopen Singers.' })
    commit(singers.filter((s) => s.id !== id))
    for (const [key, session] of sessions) if (session.singerId === id) sessions.delete(key)
    return roster()
  })
  app.post('/api/logout', async (req, reply) => {
    sessions.delete(token(req))
    reply.header('Set-Cookie', cookie(''))
    return { ok: true }
  })
}
