import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const repoRoot = path.resolve(__dirname, '../..')

export interface AppConfig {
  port: number
  host: string
  maxUploadBytes: number
  maxPages: number
  dataDir: string
  samplesDir: string
  frontendDistDir: string
  omrDockerImage: string
  omrTimeoutMs: number
  jobTtlMs: number
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3001),
    host: process.env.HOST ?? '0.0.0.0',
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 50 * 1024 * 1024),
    maxPages: Number(process.env.MAX_PAGES ?? 20),
    dataDir: process.env.DATA_DIR ?? path.join(repoRoot, 'backend/data'),
    samplesDir: path.join(repoRoot, 'samples'),
    frontendDistDir: path.join(repoRoot, 'frontend/dist'),
    omrDockerImage: process.env.OMR_DOCKER_IMAGE ?? 'notetool-omr:5.11.0-choir',
    omrTimeoutMs: Number(process.env.OMR_TIMEOUT_MS ?? 900_000),
    jobTtlMs: Number(process.env.JOB_TTL_MS ?? 7 * 24 * 60 * 60 * 1000),
    ...overrides
  }
}
