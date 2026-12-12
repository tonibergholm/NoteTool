/// <reference lib="webworker" />
export {}
const worker = self as unknown as ServiceWorkerGlobalScope
// Vite injects only versioned application assets. Scores are saved explicitly in a separate cache.
declare const SHELL_FILES: string[]
const homePath = new URL(worker.registration.scope).pathname
const files = SHELL_FILES.map((file) => homePath + file.slice(1))
const prefix = 'choir-shell-'
const version = prefix + files.join(',')
worker.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(
        [homePath, ...files].map((path) => new Request(path, { cache: 'reload' }))
      )
      await worker.skipWaiting()
    })()
  )
})
worker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key)
      }
      await worker.clients.claim()
    })()
  )
})
worker.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== worker.location.origin) return
  const home = request.mode === 'navigate' && url.pathname === homePath
  if (!home && !files.includes(url.pathname)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(version)
      if (home) {
        try {
          const response = await fetch(request)
          if (response.ok) return response
        } catch {
          // USB or network disconnected.
        }
      }
      return (await cache.match(home ? homePath : url.pathname)) ?? fetch(request)
    })()
  )
})
