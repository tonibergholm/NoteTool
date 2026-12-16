import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { buildApp } from '../backend/dist/app.js'
const dataDir = await mkdtemp(tmpdir() + '/choir-test-')
const { app } = await buildApp({ config: { dataDir } })
const origin = (await app.listen({ port: 0, host: '127.0.0.1' })) + '/'
const b = await chromium.launch({ channel: 'chrome' })
try {
  for (const title of ['Night Sky', 'Morning Song', 'Evening Song']) {
    const r = await (
      await fetch(origin + 'api/samples/jingle-bells-excerpt/open', { method: 'POST' })
    ).json()
    const res = await fetch(origin + 'api/jobs/' + r.job.jobId + '/edition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': r.revision },
      body: JSON.stringify({
        title,
        partId: 'P4',
        reviewed: true,
        instruction: '',
        passages: []
      })
    })
    assert.equal(res.status, 201)
  }
  const p = await b.newPage({ viewport: { width: 768, height: 895 }, hasTouch: true })
  p.setDefaultTimeout(5000)
  const errors: string[] = []
  p.on('pageerror', (err) => errors.push(err.message))
  const button = (name: string | RegExp) =>
    p.getByRole('button', { name, exact: typeof name === 'string' })
  await p.goto(origin + '?library=1')
  await button('Manage Night Sky').click()
  await p.getByLabel('Library name').fill('Northern Sky')
  await button('Rename').click()
  await button('Manage Northern Sky').click()
  await button('Archive').last().click()
  await button('Archive').first().click()
  await button('Manage Northern Sky').click()
  await button('Restore').click()
  await button('This week').click()
  await button(/\+ Morning Song/).click()
  await button(/\+ Northern Sky/).click()
  await button('Move up').last().click()
  await p.getByLabel('Director’s note').fill('Please bring your folders.')
  await button('Save rehearsal').click()
  await p.getByText('Please bring your folders.').waitFor()
  await p.goto(origin + '?songs=1')
  await p
    .getByRole('dialog', { name: 'Songs' })
    .getByText('Please bring your folders.')
    .waitFor()
  assert.equal(await button('Add song').count(), 0)
  await p.keyboard.press('Escape')
  await button('Songs').click()
  await p.getByLabel('Find a song').fill('northern')
  await p
    .getByRole('dialog')
    .getByRole('button', { name: /Northern Sky/ })
    .click()
  await p.getByRole('heading', { name: 'Northern Sky' }).waitFor()
  const sound = p.getByRole('combobox', { name: 'Playback sound mode' }).first()
  assert.equal(await sound.inputValue(), 'classical')
  await sound.selectOption('pop')
  const room = p.getByRole('combobox', { name: 'Room acoustics' }).first()
  await room.selectOption('hall')
  assert.equal(await room.inputValue(), 'hall')
  await room.selectOption('church')
  assert.equal(await room.inputValue(), 'church')
  await button('Suomi').click()
  await button('Näytä nuotit').waitFor()
  await button('English').click()
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext()
      const osc = ctx.createOscillator()
      const dest = ctx.createMediaStreamDestination()
      osc.connect(dest)
      osc.start()
      return dest.stream
    }
  })
  await p.getByText(/Check my tuning/).click()
  await button('Use microphone').click()
  await p.locator('output').filter({ hasText: /A4/ }).waitFor()
  await button('Stop listening').click()
  await button('Hear pitch').click()
  await room.selectOption('dry')
  await room.selectOption('hall')
  await sound.selectOption('sing-eng')
  const lang = p.getByRole('combobox', { name: 'Singing language' }).first()
  await lang.selectOption('fin')
  assert.equal(await lang.inputValue(), 'fin')
  assert.equal(await room.inputValue(), 'hall')
  await button('View score').click()
  await button('Play').click()
  await button('Pause').click()
  await p.reload()
  assert.equal(await lang.inputValue(), 'fin')
  assert.equal(await room.inputValue(), 'hall')
  await sound.selectOption('ooh')
  await button('View score').click()
  await button('Songs').click()
  await p
    .getByRole('dialog')
    .getByRole('button', { name: /Morning Song/ })
    .click()
  await p.getByRole('heading', { name: 'Morning Song' }).waitFor()
  await button('View score').click()
  await p.waitForSelector('[data-mypart-highlight]')
  for (const [width, height] of [
    [768, 920],
    [1024, 680],
    [390, 844],
    [320, 640]
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForFunction(
      () =>
        document.querySelector('main')!.getBoundingClientRect().height / innerHeight >= 0.75
    )
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true
    )
  }
  await button(/Choose bar or loop/).click()
  await p.getByPlaceholder(/Breathe/).fill('Bright vowels')
  await button('Save note').click()
  await p.reload()
  await button('View score').click()
  await button(/Bright vowels/).waitFor()
  await button(/Choose bar or loop/).click()
  await p.getByText(/Report a problem/).click()
  await p.getByPlaceholder(/director check/).fill('Check the opening')
  await button('Send report').click()
  await p.getByText('Report saved for the director.').waitFor()
  const reports = await (await fetch(origin + 'api/reports')).json()
  assert.equal(reports[0].bar, 1)
  await p.getByLabel('Loop name').fill('My entrance')
  await p.getByLabel('Through bar').selectOption('2')
  await button(/Save & loop/).click()
  await button('Songs').click()
  await button(/Save Morning Song for offline/).click()
  await button('Offline').waitFor()
  await p.goto(origin + '?songs=1')
  await button(/Morning Song.*Resume/).click()
  await button('Pause').click()
  await p.goto(origin + '?edition=' + encodeURIComponent(reports[0].jobId))
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await p.context().setOffline(true)
  await p.reload()
  await button('View score').click()
  await button('Play').click()
  await button('Pause').waitFor()
  await button('Pause').click()
  await button('Open music library').click()
  const original = await (await fetch(origin + 'api/rehearsal/' + reports[0].jobId)).json()
  const source = original.job.edition.sourceId
  const draft = await (await fetch(origin + 'api/jobs/' + source + '/result')).json()
  // The director imports a revised file with a new rehearsal mark and new draft ID.
  const revised = await (
    await fetch(origin + 'api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'revision.musicxml',
        musicXml: draft.musicXml.replace(
          '</attributes>',
          '</attributes><direction><direction-type><rehearsal>Intro</rehearsal></direction-type></direction>'
        )
      })
    })
  ).json()
  const updated = await fetch(origin + 'api/jobs/' + revised.job.jobId + '/edition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': revised.revision },
    body: JSON.stringify({
      previousId: original.job.jobId,
      title: 'Morning Song revision',
      instruction: 'Check the entrance',
      partId: 'P4',
      passages: [],
      reviewed: true
    })
  })
  assert.equal(updated.status, 201)
  await p.context().setOffline(false)
  await p.getByText('Check the entrance').waitFor()
  await button('Open new edition').click()
  await p.getByRole('heading', { name: 'Morning Song revision' }).waitFor()
  await p.getByText('Review your loops from Morning Song').waitFor()
  assert.equal(await p.getByLabel('New last bar').inputValue(), '2')
  await p.getByLabel('New last bar').selectOption('3')
  await button('Confirm and copy loop').click()
  await button('Finish review').click()
  await button('View score').click()
  assert.equal(await button(/Bright vowels/).count(), 0)
  await button(/Choose bar or loop/).click()
  await button(/My entrance.*3/).waitFor()
  await p.getByLabel('Through bar').selectOption('2')
  await button('Intro · 1–4').click()
  assert.equal(await p.getByLabel('Through bar').inputValue(), '4')
  await p.goto(origin + '?edition=' + reports[0].jobId)
  await button('View score').click()
  await button(/Bright vowels/).waitFor()
  await button(/Choose bar or loop/).click()
  await button(/My entrance.*2/).waitFor()

  await p.goto(origin + '?library=1')
  await button('Add song').click()
  const photo = await p.screenshot({ type: 'jpeg' })
  await p.locator('input[accept*="image"]').setInputFiles(
    ['one', 'two'].map((name) => ({
      name: name + '.jpg',
      mimeType: 'image/jpeg',
      buffer: photo
    }))
  )
  await button('Rotate page 1').click()
  await button('Move page 2 up').click()
  await button('Remove page 2').click()
  await p.getByLabel('Lyric language').selectOption('fin')
  await button('Import MusicXML').click()
  await p
    .locator('input[type=file][multiple][accept*=musicxml]')
    .setInputFiles([
      'samples/simple-satb-choral.musicxml',
      'samples/jingle-bells-excerpt.musicxml'
    ])
  await p.getByText(/2 of 2 scores saved/).waitFor()
  await button('View songs').click()
  await button('Drafts').click()
  await button('Manage simple-satb-choral').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed library, touch, practice, reports and batch import checks')
} finally {
  await b.close()
  app.server.closeAllConnections()
  await app.close()
  await rm(dataDir, { recursive: true, force: true })
}
