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
    registerAccess(app, dir + '/keys.json', origin + '/choir', dir + '/singers.json')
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

it('issues private singer keys, persists them across restart and revokes live sessions', async () => {
  const dir = mkdtempSync(tmpdir() + '/choir-roster-')
  const origin = 'https://choir.example'
  const admin = randomBytes(18).toString('hex')
  writeFileSync(
    dir + '/keys.json',
    JSON.stringify({ [createHash('sha256').update(admin).digest('hex')]: 'director' })
  )
  function build() {
    const app = Fastify()
    registerAccess(app, dir + '/keys.json', origin + '/choir', dir + '/singers.json')
    app.get('/api/songs', async () => [])
    return app
  }
  let app = build()
  const login = async (code: string) =>
    app.inject({ method: 'POST', url: '/api/login', headers: { origin }, payload: { code } })
  const cookie = async (code: string) =>
    String((await login(code)).headers['set-cookie']).split(';')[0]
  try {
    const owner = await cookie(admin)
    const issue = (name: string) =>
      app.inject({
        method: 'POST',
        url: '/api/singers',
        headers: { cookie: owner, origin },
        payload: { name }
      })
    const created = await issue('Alto 1')
    expect(created.statusCode).toBe(201)
    const { code, members } = created.json()
    expect(Object.keys(members[0]).sort()).toEqual(['createdAt', 'id', 'name'])
    expect((await issue(' alto 1 ')).statusCode).toBe(409)
    const second = (await issue('Tenor')).json().code
    await app.close()
    app = build()
    const a = await cookie(code),
      b = await cookie(code),
      c = await cookie(second)
    const url = '/api/singers/' + members[0].id
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      expect(
        (
          await app.inject({
            method,
            url: method === 'DELETE' ? url : '/api/singers',
            headers: { origin, cookie: a }
          })
        ).statusCode
      ).toBe(403)
    }
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url,
          headers: { origin, cookie: await cookie(admin) }
        })
      ).statusCode
    ).toBe(200)
    for (const credential of [a, b])
      expect(
        (await app.inject({ url: '/api/songs', headers: { cookie: credential } })).statusCode
      ).toBe(401)
    expect((await app.inject({ url: '/api/songs', headers: { cookie: c } })).statusCode).toBe(
      200
    )
    expect((await login(code)).statusCode).toBe(401)
    await app.close()
    app = build()
    expect((await login(code)).statusCode).toBe(401)
    expect((await login(second)).statusCode).toBe(200)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true })
  }
})
