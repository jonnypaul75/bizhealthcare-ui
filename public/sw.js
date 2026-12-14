const CACHE = 'bizsuite-healthcare-v4'
const scopeUrl = new URL(self.registration.scope)
const basePath = scopeUrl.pathname
const appUrl = `${basePath}`.replace(/\/+$/, '/') || '/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([
      appUrl,
      `${basePath}manifest.webmanifest`,
      `${basePath}icons/icon-192.png`,
      `${basePath}icons/icon-512.png`,
    ])).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith(`${basePath}api`)) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(appUrl, copy))
          return response
        })
        .catch(async () => (await caches.match(appUrl)) || Response.error()),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      })
      return cached || network
    }),
  )
})
