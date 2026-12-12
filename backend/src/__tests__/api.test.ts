import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildApp } from '../app.js'
import type { Extractor } from '../extractors/extractor.js'

const sampleJinglePath = path.resolve(
  process.cwd(),
  '../samples/jingle-bells-excerpt.musicxml'
)
const sampleJingleXml = fs.readFileSync(sampleJinglePath, 'utf8')

function buildMultipartPayload(
  fieldName: string,
  fileName: string,
  contentType: string,
  content: Buffer,
  fields: Record<string, string> = {}
): { payload: Buffer; contentTypeHeader: string } {
  const boundary = '----ChoirNoterBoundary123456'
  const parts: Buffer[] = []

  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
      )
    )
  }

  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${contentType}\r\n\r\n`
    )
  )
  parts.push(content)
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`))

  return {
    payload: Buffer.concat(parts),
    contentTypeHeader: `multipart/form-data; boundary=${boundary}`
  }
}

describe('Choir Noter Backend API', () => {
  let tmpDataDir: string

  beforeEach(() => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notetool-api-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDataDir, { recursive: true, force: true })
  })

  it('retains imported scores and edits across cleanup while expiring unused samples', async () => {
    const config = { dataDir: tmpDataDir, jobTtlMs: 1 }
    const { app } = await buildApp({ config })
    const sample = await app.inject({
      method: 'POST',
      url: '/api/samples/jingle-bells-excerpt/open'
    })
    const imported = await app.inject({
      method: 'POST',
      url: '/api/import',
      payload: { musicXml: sampleJingleXml }
    })
    const id = imported.json().job.jobId
    const edit = await app.inject({
      method: 'POST',
      url: `/api/jobs/${id}/patch`,
      payload: { type: 'set_tempo', tempoBpm: 90 }
    })
    expect(edit.statusCode).toBe(200)
    await app.close()
    for (const job of [id, sample.json().job.jobId]) {
      fs.utimesSync(path.join(tmpDataDir, 'jobs', job), 1, 1)
    }
    const restarted = await buildApp({ config })
    expect(await restarted.store.getJob(sample.json().job.jobId)).toBeNull()
    const result = await restarted.app.inject({ method: 'GET', url: `/api/jobs/${id}/result` })
    expect(result.json()).toMatchObject({
      job: { patchCount: 1 },
      score: { defaultTempoBpm: 90 }
    })
    await restarted.app.close()
  })

  it('serves health and built-in samples', async () => {
    const mockExtractor: Extractor = {
      name: 'mock-omr',
      isAvailable: async () => ({ available: true, engine: 'mock-omr' }),
      extract: async () => ({
        musicXml: sampleJingleXml,
        diagnostics: {
          engine: 'mock-omr',
          preprocessed: true,
          removeHighlighter: true,
          warnings: [],
          logs: ['ok']
        }
      })
    }

    const { app } = await buildApp({
      config: { dataDir: tmpDataDir },
      extractor: mockExtractor
    })

    const healthRes = await app.inject({ method: 'GET', url: '/api/health' })
    expect(healthRes.statusCode).toBe(200)
    expect(healthRes.json()).toMatchObject({
      ok: true,
      omr: { available: true, engine: 'mock-omr' }
    })

    const samplesRes = await app.inject({ method: 'GET', url: '/api/samples' })
    expect(samplesRes.statusCode).toBe(200)
    expect(samplesRes.json().samples).toHaveLength(2)

    const openRes = await app.inject({
      method: 'POST',
      url: '/api/samples/jingle-bells-excerpt/open'
    })
    expect(openRes.statusCode).toBe(200)
    const body = openRes.json()
    expect(body.score.parts).toHaveLength(8)
    expect(body.job.jobId).toBeTruthy()

    await app.close()
  })

  it('serializes competing edits and keeps reviewed editions stable across undo and restart', async () => {
    const config = { dataDir: tmpDataDir }
    const { app } = await buildApp({ config })
    const initial = (
      await app.inject({ method: 'POST', url: '/api/samples/jingle-bells-excerpt/open' })
    ).json()
    const base = '/api/jobs/' + initial.job.jobId
    const headers = { 'if-match': initial.revision }
    const payload = {
      type: 'update_lyric',
      noteId: initial.score.parts[3].notes[0].id,
      text: 'Sing'
    }
    const edit = () => app.inject({ method: 'POST', url: base + '/patch', headers, payload })
    const results = await Promise.all([edit(), edit()])
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409])
    const current = results.find((r) => r.statusCode === 200)!.json()
    const undo = (revision: string) =>
      app.inject({
        method: 'DELETE',
        url: base + '/patches/last',
        headers: { 'if-match': revision }
      })
    expect((await undo(initial.revision)).statusCode).toBe(409)
    const prepare = (reviewed: boolean, revision = current.revision, end = 1) =>
      app.inject({
        method: 'POST',
        url: base + '/edition',
        headers: { 'if-match': revision },
        payload: {
          title: 'Rehearsal',
          instruction: 'Slowly',
          partId: 'P4',
          reviewed,
          passages: [{ name: 'Opening', start: 1, end, speed: 0.75 }]
        }
      })
    expect((await prepare(false)).statusCode).toBe(400)
    expect((await prepare(true, initial.revision)).statusCode).toBe(409)
    expect((await prepare(true, current.revision, 999)).statusCode).toBe(400)
    const saved = await prepare(true)
    expect(
      (await app.inject({ method: 'GET', url: '/api/rehearsal/' + initial.job.jobId }))
        .statusCode
    ).toBe(404)
    expect(
      (await app.inject({ method: 'GET', url: '/api/rehearsal/latest' })).json().job.jobId
    ).toBe(saved.json().job.jobId)
    expect(saved.statusCode).toBe(201)
    const edition = '/api/jobs/' + saved.json().job.jobId
    expect(
      (await app.inject({ method: 'POST', url: edition + '/patch', payload })).statusCode
    ).toBe(409)
    expect(
      (await app.inject({ method: 'DELETE', url: edition + '/patches/last' })).statusCode
    ).toBe(409)
    expect((await undo(current.revision)).json().musicXml).toBe(initial.musicXml)
    await app.close()
    const folder = path.join(tmpDataDir, 'jobs', saved.json().job.jobId)
    const hash = createHash('sha256')
      .update(fs.readFileSync(path.join(folder, 'base.musicxml')))
      .digest('hex')
    const guide = { hash, tempoScale: 0.75, clips: { test: 'AAAA' } }
    const file = path.join(folder, 'singing-guide.json')
    fs.writeFileSync(file, JSON.stringify(guide))
    const restarted = await buildApp({ config })
    const copy = (
      await restarted.app.inject({ method: 'GET', url: edition + '/result' })
    ).json()
    expect(copy.score.guide).toEqual(guide)
    expect(copy.musicXml).toBe(current.musicXml)
    expect(copy.job.edition.revision).toBe(current.revision)
    expect(copy.score.parts[3].notes[0].lyric).toBe('Sing')
    await restarted.app.close()
    fs.writeFileSync(file, JSON.stringify({ ...guide, hash: 'stale' }))
    const fresh = await buildApp({ config })
    const after = (
      await fresh.app.inject({ method: 'GET', url: '/api/rehearsal/latest' })
    ).json()
    expect(after.score.guide).toBeUndefined()
    await fresh.app.close()
  })

  it('links structural revisions by explicit selection and rejects conflicting or missing links', async () => {
    const { app } = await buildApp({ config: { dataDir: tmpDataDir } })
    try {
      const draft = async () =>
        (
          await app.inject({
            method: 'POST',
            url: '/api/import',
            payload: { musicXml: sampleJingleXml }
          })
        ).json()
      const a = await draft(),
        b = await draft(),
        other = await draft()
      const publish = (source: typeof a, previousId?: string) =>
        app.inject({
          method: 'POST',
          url: '/api/jobs/' + source.job.jobId + '/edition',
          headers: { 'if-match': source.revision },
          payload: {
            previousId,
            title: 'Shared title',
            partId: 'P4',
            reviewed: true,
            instruction: '',
            passages: []
          }
        })
      const first = (await publish(a)).json().job
      const unrelated = (await publish(other)).json().job
      expect(unrelated.edition.seriesId).not.toBe(first.edition.seriesId)
      expect((await publish(b, a.job.jobId)).statusCode).toBe(409)
      const next = (await publish(b, first.jobId)).json().job
      expect(next.edition.sourceId).toBe(b.job.jobId)
      expect(next.edition.seriesId).toBe(first.edition.seriesId)
      expect((await publish(b)).json().job.edition.seriesId).toBe(first.edition.seriesId)
      expect((await publish(b, unrelated.jobId)).statusCode).toBe(409)
    } finally {
      await app.close()
    }
  })

  it('limits tablets to active editions and keeps archive and setlist changes across restart', async () => {
    const config = { dataDir: tmpDataDir }
    const { app } = await buildApp({ config })
    const remoteAddress = '192.168.10.11'
    const source = (
      await app.inject({
        method: 'POST',
        url: '/api/import',
        payload: { musicXml: sampleJingleXml }
      })
    ).json()
    const published = (
      await app.inject({
        method: 'POST',
        url: '/api/jobs/' + source.job.jobId + '/edition',
        headers: { 'if-match': source.revision },
        payload: { title: 'Song', instruction: '', reviewed: true, partId: 'P4', passages: [] }
      })
    ).json()
    const id = published.job.jobId
    const plan = { order: [id], version: 0, date: '', message: 'Tomorrow' }
    const save = () => app.inject({ method: 'PUT', url: '/api/plan', payload: plan })
    expect((await save()).statusCode).toBe(200)
    expect((await save()).statusCode).toBe(409)
    const list = () => app.inject({ method: 'GET', url: '/api/songs', remoteAddress })
    expect((await list()).json().jobs.map((j: { jobId: string }) => j.jobId)).toEqual([id])
    expect(
      (await app.inject({ method: 'GET', url: '/api/jobs', remoteAddress })).statusCode
    ).toBe(403)
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/import',
          remoteAddress,
          payload: { musicXml: sampleJingleXml }
        })
      ).statusCode
    ).toBe(403)
    const url = '/api/jobs/' + id + '/library'
    expect(
      (await app.inject({ method: 'PATCH', url, remoteAddress, payload: { archived: true } }))
        .statusCode
    ).toBe(403)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url,
          payload: { archived: true, name: 'Another name' }
        })
      ).statusCode
    ).toBe(200)
    expect((await list()).json()).toMatchObject({ jobs: [], plan: { order: [] } })
    expect(
      (await app.inject({ method: 'GET', url: '/api/rehearsal/' + id, remoteAddress }))
        .statusCode
    ).toBe(404)
    await app.close()
    const restarted = await buildApp({ config })
    await restarted.app.inject({ method: 'PATCH', url, payload: { archived: false } })
    const restored = (
      await restarted.app.inject({ method: 'GET', url: '/api/songs', remoteAddress })
    ).json()
    expect(restored).toMatchObject({
      jobs: [{ libraryName: 'Another name' }],
      plan: { order: [id], message: 'Tomorrow' }
    })
    await restarted.app.close()
  })

  it('recovers interrupted scans and supports cancellation and retry with the original options', async () => {
    const config = { dataDir: tmpDataDir, maxPages: 12 }
    const first = await buildApp({ config })
    const id = 'job-stopped'
    const now = new Date().toISOString()
    await first.store.createJob({
      jobId: id,
      status: 'extracting',
      fileName: 'Scan.pdf',
      sourceType: 'pdf',
      progress: 31,
      stageLabel: 'Busy',
      patchCount: 0,
      createdAt: now,
      updatedAt: now,
      diagnostics: {
        engine: 'mock',
        removeHighlighter: false,
        preprocessed: false,
        processedPages: '2-3',
        logs: [],
        warnings: []
      }
    })
    const pdf = first.store.getUploadPath(id + '.pdf')
    fs.writeFileSync(pdf, '%PDF-test')
    await first.app.close()
    let attempt = 0
    const { app, store } = await buildApp({
      config,
      extractor: {
        name: 'mock',
        isAvailable: async () => ({ available: true, engine: 'mock' }),
        extract: async (_, opts) => {
          expect(opts).toMatchObject({
            removeHighlighter: false,
            pageRange: '2-3',
            maxPages: 12
          })
          if (!attempt++)
            await new Promise((_, reject) => {
              opts.signal?.throwIfAborted()
              opts.signal?.addEventListener('abort', () => reject(Error('Cancelled')))
            })
          return {
            musicXml: sampleJingleXml,
            diagnostics: {
              engine: 'mock',
              removeHighlighter: false,
              preprocessed: true,
              logs: [],
              warnings: []
            }
          }
        }
      }
    })
    expect((await store.getJob(id))?.status).toBe('failed')
    const waitFor = async (stage: string) => {
      for (let n = 0; n < 100; n++) {
        const job = await store.getJob(id)
        if (job?.status === stage) return
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      throw Error('Timed out waiting for ' + stage)
    }
    const retry = () => app.inject({ method: 'POST', url: '/api/jobs/' + id + '/retry' })
    expect((await retry()).statusCode).toBe(202)
    await waitFor('preprocessing')
    while (!attempt) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(
      (await app.inject({ method: 'POST', url: '/api/jobs/' + id + '/cancel' })).statusCode
    ).toBe(200)
    await waitFor('failed')
    expect(fs.existsSync(pdf)).toBe(true)
    await retry()
    await waitFor('done')
    await app.close()
    expect(fs.existsSync(pdf)).toBe(false)
  })

  it('imports .mxl archives and supports patch, rejection, undo, and MusicXML export', async () => {
    const { app } = await buildApp({ config: { dataDir: tmpDataDir } })

    const zip = new JSZip()
    zip.file(
      'META-INF/container.xml',
      '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>'
    )
    zip.file('score.musicxml', sampleJingleXml)
    const mxlBuf = Buffer.from(await zip.generateAsync({ type: 'uint8array' }))

    const mp = buildMultipartPayload(
      'file',
      'test-choir.mxl',
      'application/vnd.recordare.musicxml',
      mxlBuf
    )

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: { 'content-type': mp.contentTypeHeader },
      payload: mp.payload
    })
    expect(importRes.statusCode).toBe(201)
    const imported = importRes.json()
    const jobId = imported.job.jobId
    const targetNote = imported.score.parts[3].notes[0] // Alto 2 first note

    // Valid lyric patch
    const patchRes = await app.inject({
      method: 'POST',
      url: `/api/jobs/${jobId}/patch`,
      payload: {
        type: 'update_lyric',
        noteId: targetNote.id,
        text: 'La'
      }
    })
    expect(patchRes.statusCode).toBe(200)
    expect(patchRes.json().score.parts[3].notes[0].lyric).toBe('La')
    expect(patchRes.json().patches).toHaveLength(1)

    // Valid rename_part patch
    const renameRes = await app.inject({
      method: 'POST',
      url: `/api/jobs/${jobId}/patch`,
      payload: {
        type: 'rename_part',
        partId: 'P4',
        name: 'Alto 2 (Solo)',
        abbreviation: 'A2'
      }
    })
    expect(renameRes.statusCode).toBe(200)
    expect(renameRes.json().score.parts[3].name).toBe('Alto 2 (Solo)')
    expect(renameRes.json().patches).toHaveLength(2)

    // Undo rename_part
    const undoRename = await app.inject({
      method: 'DELETE',
      url: `/api/jobs/${jobId}/patches/last`
    })
    expect(undoRename.statusCode).toBe(200)
    expect(undoRename.json().patches).toHaveLength(1)

    // Invalid overflowing duration patch returns 422 and preserves valid state
    const badPatchRes = await app.inject({
      method: 'POST',
      url: `/api/jobs/${jobId}/patch`,
      payload: {
        type: 'update_duration',
        noteId: targetNote.id,
        noteType: 'whole',
        dots: 0
      }
    })
    expect(badPatchRes.statusCode).toBe(422)
    expect(badPatchRes.json().ok).toBe(false)

    // Export MusicXML reflects the valid patch
    const xmlRes = await app.inject({
      method: 'GET',
      url: `/api/jobs/${jobId}/musicxml`
    })
    expect(xmlRes.statusCode).toBe(200)
    expect(xmlRes.body).toContain('<text>La</text>')

    // Undo restores original lyric
    const undoRes = await app.inject({
      method: 'DELETE',
      url: `/api/jobs/${jobId}/patches/last`
    })
    expect(undoRes.statusCode).toBe(200)
    expect(undoRes.json().patches).toHaveLength(0)
    expect(undoRes.json().score.parts[3].notes[0].lyric).toBe('Ba')

    // Saved jobs listing includes the imported score
    const listRes = await app.inject({ method: 'GET', url: '/api/jobs' })
    expect(listRes.statusCode).toBe(200)
    expect(listRes.json().jobs.some((j: { jobId: string }) => j.jobId === jobId)).toBe(true)

    await app.close()
  })

  it('rejects non-PDF uploads and processes valid PDF uploads through Extractor queue', async () => {
    const mockExtractor: Extractor = {
      name: 'mock-omr',
      isAvailable: async () => ({ available: true, engine: 'mock-omr' }),
      extract: async (_pdfPath, options) => ({
        musicXml: sampleJingleXml,
        diagnostics: {
          engine: 'mock-omr',
          preprocessed: true,
          removeHighlighter: options.removeHighlighter,
          pageCount: 1,
          processedPages: options.pageRange,
          warnings: [],
          logs: ['mock extraction complete']
        }
      })
    }

    const { app } = await buildApp({
      config: { dataDir: tmpDataDir },
      extractor: mockExtractor
    })

    // Reject spoofed non-PDF file
    const badMp = buildMultipartPayload(
      'file',
      'evil.pdf',
      'application/pdf',
      Buffer.from('NOT A PDF FILE')
    )
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { 'content-type': badMp.contentTypeHeader },
      payload: badMp.payload
    })
    expect(badRes.statusCode).toBe(400)

    // Accept valid %PDF- file
    const goodMp = buildMultipartPayload(
      'file',
      'choir.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.4\n%%EOF\n'),
      { removeHighlighter: 'false', pageRange: '1-2' }
    )
    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/upload',
      headers: { 'content-type': goodMp.contentTypeHeader },
      payload: goodMp.payload
    })
    expect(uploadRes.statusCode).toBe(202)
    const { jobId } = uploadRes.json()

    // Poll until done
    let status = 'queued'
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const jobRes = await app.inject({ method: 'GET', url: `/api/jobs/${jobId}` })
      expect(jobRes.statusCode).toBe(200)
      status = jobRes.json().status
      if (status === 'done' || status === 'failed') break
      await new Promise((r) => setTimeout(r, 25))
    }
    expect(status).toBe('done')

    const resultRes = await app.inject({
      method: 'GET',
      url: `/api/jobs/${jobId}/result`
    })
    expect(resultRes.statusCode).toBe(200)
    expect(resultRes.json().score.parts).toHaveLength(8)
    expect(resultRes.json().job.diagnostics.removeHighlighter).toBe(false)
    expect(resultRes.json().job.diagnostics.processedPages).toBe('1-2')

    await app.close()
  })
})
