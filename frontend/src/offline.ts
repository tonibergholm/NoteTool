import { appPath } from './paths'
import type { ScoreJobRecord, ScoreResultPayload } from '@notetool/shared'

export type Download = Pick<ScoreJobRecord, 'jobId' | 'fileName' | 'updatedAt'>

const library = 'choir-downloads-v1'
const available = import.meta.env.PROD && 'serviceWorker' in navigator && 'caches' in window
const url = (id: string) => appPath('/practice-copy/') + encodeURIComponent(id)

export function registerOffline() {
  if (available) {
    void navigator.serviceWorker
      .register(appPath('/offline-worker.js'), { type: 'module' })
      .catch(() => undefined)
  }
}

export async function downloadScore(payload: ScoreResultPayload) {
  if (!available)
    throw new Error('Offline practice needs the built app on HTTPS or localhost.')
  const registration = await navigator.serviceWorker.register(appPath('/offline-worker.js'), {
    type: 'module'
  })
  const worker = registration.installing ?? registration.waiting ?? registration.active
  if (!worker) throw new Error('Could not prepare offline playback.')
  if (worker.state !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (worker.state === 'activated') resolve()
        if (worker.state === 'redundant')
          reject(new Error('Could not download the player. Try again.'))
      }
      worker.addEventListener('statechange', check)
      check()
    })
  }
  const cache = await caches.open(library)
  const job = { ...payload.job, diagnostics: { ...payload.job.diagnostics, logs: [] } }
  await cache.put(
    url(job.jobId),
    new Response(JSON.stringify({ ...payload, job }), {
      headers: {
        'Content-Type': 'application/json',
        'X-Choir-Piece': encodeURIComponent(
          JSON.stringify({
            jobId: job.jobId,
            fileName: job.fileName,
            updatedAt: job.updatedAt
          })
        )
      }
    })
  )
}

export async function downloaded(id: string): Promise<ScoreResultPayload | null> {
  if (!available) return null
  const res = await (await caches.open(library)).match(url(id))
  return res ? res.json() : null
}

export async function downloads(): Promise<Download[]> {
  if (!available) return []
  const cache = await caches.open(library)
  const jobs: Download[] = []
  for (const request of await cache.keys()) {
    const response = await cache.match(request)
    const info = response?.headers.get('X-Choir-Piece')
    if (info) jobs.push(JSON.parse(decodeURIComponent(info)))
  }
  return jobs
}

export async function removeDownload(id: string) {
  await (await caches.open(library)).delete(url(id))
}
