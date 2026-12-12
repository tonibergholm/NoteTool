import fs from 'node:fs/promises'
import path from 'node:path'
import type { EditPatch, ScoreJobRecord, SingingGuide } from '@notetool/shared'

const SAFE_JOB_ID_RE = /^[a-zA-Z0-9_-]{4,96}$/

export class JobStore {
  private readonly jobsRoot: string
  private readonly uploadsRoot: string

  constructor(private readonly dataDir: string) {
    this.jobsRoot = path.join(dataDir, 'jobs')
    this.uploadsRoot = path.join(dataDir, 'uploads')
  }

  async init(): Promise<void> {
    await fs.mkdir(this.jobsRoot, { recursive: true })
    await fs.mkdir(this.uploadsRoot, { recursive: true })
  }

  getUploadPath(fileName: string): string {
    return path.join(this.uploadsRoot, fileName)
  }

  private resolveJobDir(jobId: string): string {
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      throw new Error('Invalid job ID format.')
    }
    return path.join(this.jobsRoot, jobId)
  }

  private writeSeq = 0

  private async writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
    this.writeSeq += 1
    const tmpPath = `${filePath}.tmp-${process.pid}-${this.writeSeq}`
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
    await fs.rename(tmpPath, filePath)
  }

  async readLibrary<T>(key: 'plan' | 'reports', fallback: T): Promise<T> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.dataDir, key + '.json'), 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback
      throw e
    }
  }
  async saveLibrary(key: 'plan' | 'reports', data: unknown) {
    await this.writeJsonAtomic(path.join(this.dataDir, key + '.json'), data)
  }

  async createJob(record: ScoreJobRecord, baseAnnotatedXml?: string): Promise<void> {
    const dir = this.resolveJobDir(record.jobId)
    await fs.mkdir(dir, { recursive: true })
    await this.writeJsonAtomic(path.join(dir, 'patches.json'), [])
    if (baseAnnotatedXml !== undefined) {
      await this.saveBaseXml(record.jobId, baseAnnotatedXml)
    }
    await this.writeJsonAtomic(path.join(dir, 'meta.json'), record)
  }

  async getJob(jobId: string): Promise<ScoreJobRecord | null> {
    try {
      const dir = this.resolveJobDir(jobId)
      const raw = await fs.readFile(path.join(dir, 'meta.json'), 'utf8')
      return JSON.parse(raw) as ScoreJobRecord
    } catch {
      return null
    }
  }

  async updateJob(record: ScoreJobRecord): Promise<void> {
    const dir = this.resolveJobDir(record.jobId)
    const updated: ScoreJobRecord = {
      ...record,
      updatedAt: new Date().toISOString()
    }
    await this.writeJsonAtomic(path.join(dir, 'meta.json'), updated)
  }

  async saveBaseXml(jobId: string, baseAnnotatedXml: string): Promise<void> {
    const dir = this.resolveJobDir(jobId)
    const file = path.join(dir, 'base.musicxml')
    await fs.writeFile(file + '.tmp', baseAnnotatedXml, 'utf8')
    await fs.rename(file + '.tmp', file)
  }

  async getGuide(jobId: string, hash: string): Promise<SingingGuide | undefined> {
    try {
      const file = path.join(this.resolveJobDir(jobId), 'singing-guide.json')
      const data = JSON.parse(await fs.readFile(file, 'utf8'))
      if (
        data?.hash === hash &&
        typeof data.clips === 'object' &&
        data.clips &&
        Number.isFinite(data.tempoScale) &&
        data.tempoScale >= 0.5 &&
        data.tempoScale <= 2
      )
        return data
    } catch (e) {
      // A guide is optional and its absence must never prevent reading the score.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn('Cannot load singing guide for', jobId)
    }
    return undefined
  }

  async getBaseXml(jobId: string): Promise<string | null> {
    try {
      const dir = this.resolveJobDir(jobId)
      return await fs.readFile(path.join(dir, 'base.musicxml'), 'utf8')
    } catch {
      return null
    }
  }

  async getPatches(jobId: string): Promise<EditPatch[]> {
    try {
      const dir = this.resolveJobDir(jobId)
      const raw = await fs.readFile(path.join(dir, 'patches.json'), 'utf8')
      const patches = JSON.parse(raw)
      if (!Array.isArray(patches)) throw Error('Unreadable edit history.')
      return patches
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code === 'ENOENT' &&
        (await this.getJob(jobId))?.patchCount === 0
      )
        return []
      throw Error(
        'Could not read the edit history. Restore this score from backup before editing.'
      )
    }
  }

  async savePatches(jobId: string, patches: EditPatch[]): Promise<void> {
    const dir = this.resolveJobDir(jobId)
    await this.writeJsonAtomic(path.join(dir, 'patches.json'), patches)
  }

  async listJobs(): Promise<ScoreJobRecord[]> {
    const records: ScoreJobRecord[] = []
    try {
      const entries = await fs.readdir(this.jobsRoot, { withFileTypes: true })
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i]
        if (!entry.isDirectory()) continue
        const job = await this.getJob(entry.name)
        if (job) {
          records.push(job)
        }
      }
    } catch {
      return []
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return records
  }

  async recoverImports(ttlMs: number) {
    for (const job of await this.listJobs()) {
      if (job.sourceType !== 'pdf' || job.status === 'done' || job.status === 'failed')
        continue
      await this.updateJob({
        ...job,
        status: 'failed',
        stageLabel: 'Interrupted scan',
        error: 'The server restarted during recognition. Retry or select the PDF again.'
      })
    }
    for (const file of await fs.readdir(this.uploadsRoot)) {
      if (!/^job-[a-zA-Z0-9_-]+[.]pdf$/.test(file)) continue
      const path = this.getUploadPath(file)
      const stat = await fs.stat(path)
      if (stat.mtimeMs < Date.now() - ttlMs) await fs.unlink(path)
    }
  }

  async cleanupExpired(ttlMs: number): Promise<number> {
    let removed = 0
    try {
      const entries = await fs.readdir(this.jobsRoot, { withFileTypes: true })
      const cutoff = Date.now() - ttlMs
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i]
        if (!entry.isDirectory()) continue
        // Preserve imported scores, edited samples and unknown or interrupted records.
        const job = await this.getJob(entry.name)
        if (!job) continue
        const disposable =
          (job.status === 'failed' &&
            job.sourceType === 'pdf' &&
            !job.patchCount &&
            !(await this.getBaseXml(job.jobId))) ||
          (job.sourceType === 'sample' && job.status === 'done' && job.patchCount === 0)
        if (!disposable) continue
        const dir = path.join(this.jobsRoot, entry.name)
        const stat = await fs.stat(dir)
        if (stat.mtimeMs < cutoff) {
          await fs.rm(dir, { recursive: true, force: true })
          removed += 1
        }
      }
    } catch {
      // Ignore cleanup errors on startup
    }
    return removed
  }
}
