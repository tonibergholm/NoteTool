import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { applyPatches, reviewBars, type ScoreJobRecord } from '@notetool/shared'

const [action = 'check', from = process.env.DATA_DIR || 'backend/data', to] =
  process.argv.slice(2)
const source = resolve(from)
const destination = to
  ? resolve(to)
  : join(source, 'backups', 'library-' + new Date().toISOString().replaceAll(':', '-'))
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
async function inventory(root: string) {
  const rows = []
  const jobs = join(root, 'jobs')
  for (const entry of (await readdir(jobs, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    if (!entry.isDirectory()) continue
    const dir = join(jobs, entry.name)
    const job: ScoreJobRecord = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8'))
    if (job.jobId !== entry.name) throw Error('Mismatched folder ' + entry.name)
    if (job.status !== 'done') continue
    const patches = JSON.parse(await readFile(join(dir, 'patches.json'), 'utf8'))
    if (job.sourceType === 'sample' && !patches.length) continue
    if (patches.length !== job.patchCount) throw Error('Edit count mismatch in ' + entry.name)
    const base = await readFile(join(dir, 'base.musicxml'), 'utf8')
    const result = applyPatches(base, patches)
    if (!result.ok) throw Error(job.jobId + ' · ' + result.error)
    rows.push({
      id: job.jobId,
      name: job.libraryName || job.fileName,
      kind: job.edition ? 'edition' : 'draft',
      archived: !!job.archived,
      edits: patches.length,
      bars: result.score.measures.length,
      flags: reviewBars(result.score).length,
      checksum: hash(JSON.stringify([job, patches, base, result.xml, result.score]))
    })
  }
  const extras: Record<string, string> = {}
  for (const file of ['plan.json', 'reports.json']) {
    if (!(await stat(join(root, file)).catch(() => null))) continue
    const text = await readFile(join(root, file), 'utf8')
    JSON.parse(text)
    extras[file] = hash(text)
  }
  return { rows, extras }
}
const before = await inventory(source)
console.table(before.rows.map(({ checksum, ...row }) => row))
if (action !== 'check') {
  if (!['backup', 'restore'].includes(action) || (action === 'restore' && !to))
    throw Error('Use check, backup, or restore SOURCE NEW_FOLDER')
  if (action === 'restore') {
    const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'))
    // Review heuristics evolve independently of the stored music and its checksum.
    const fingerprint = (data: typeof before) =>
      JSON.stringify({ ...data, rows: data.rows.map(({ flags, ...stored }) => stored) })
    if (fingerprint(manifest) !== fingerprint(before))
      throw Error('Backup has changed since verification.')
  }
  await mkdir(resolve(destination, '..'), { recursive: true })
  await mkdir(destination, { mode: 0o700 })
  await mkdir(join(destination, 'jobs'))
  for (const { id } of before.rows)
    await cp(join(source, 'jobs', id), join(destination, 'jobs', id), {
      recursive: true,
      force: false,
      errorOnExist: true
    })
  for (const file of Object.keys(before.extras))
    await cp(join(source, file), join(destination, file))
  const after = await inventory(destination)
  if (JSON.stringify(after) !== JSON.stringify(before))
    throw Error('Copy incomplete or library changed during backup. Repeat in a new folder.')
  if (action === 'backup')
    await writeFile(join(destination, 'manifest.json'), JSON.stringify(after, null, 2))
  console.log('Verified ' + after.rows.length + ' saved scores at ' + destination)
}
