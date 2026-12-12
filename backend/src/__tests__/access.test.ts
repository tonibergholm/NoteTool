import Fastify from 'fastify'
import { it, expect } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { registerAccess } from '../access.js'

it('separates director and singer access and expires signed-out sessions', async () => {
  const app = Fastify()
  const dir = mkdtempSync(tmpdir() + '/choir-access-')
  const origin = 'https://choir.example'
  try {
    const roles = ['director', 'singer']
    const keys = roles.map(() => randomBytes(16).toString('hex'))
    writeFileSync(
      dir + '/keys.json',
      JSON.stringify(
        Object.fromEntries(
          keys.map((k, i) => [createHash('sha256').update(k).digest('hex'), roles[i]])
        )
      )
    )
    registerAccess(app, dir + '/keys.json', origin + '/choir')
    app.get('/api/jobs', async () => [])
    app.get('/api/songs', async () => [])
    expect((await app.inject('/api/songs')).statusCode).toBe(401)
    for (const [i, code] of keys.entries()) {
      const response = await app.inject({
        url: '/api/login',
        method: 'POST',
        payload: { code },
        headers: { origin }
      })
      expect(response.json().role).toBe(roles[i])
      const cookie = String(response.headers['set-cookie']).split(';')[0]
      expect((await app.inject({ url: '/api/jobs', headers: { cookie } })).statusCode).toBe(
        i === 0 ? 200 : 403
      )
      expect((await app.inject({ url: '/api/songs', headers: { cookie } })).statusCode).toBe(
        200
      )
      expect(
        (await app.inject({ url: '/api/logout', method: 'POST', headers: { cookie, origin } }))
          .statusCode
      ).toBe(200)
      expect((await app.inject({ url: '/api/songs', headers: { cookie } })).statusCode).toBe(
        401
      )
    }
  } finally {
    await app.close()
    rmSync(dir, { recursive: true })
  }
})
