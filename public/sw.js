// Never cache API responses, documents or employee information.
self.addEventListener('fetch', (event) => {
  const u = new URL(event.request.url)
  if (
    u.origin === self.location.origin &&
    u.pathname.startsWith('/assets/') &&
    event.request.method === 'GET'
  ) {
    event.respondWith(
      caches.open('laya-assets-v1').then(async (cache) => {
        const hit = await cache.match(event.request)
        if (hit) return hit
        const result = await fetch(event.request)
        if (result.ok) await cache.put(event.request, result.clone())
        return result
      }),
    )
  }
})
