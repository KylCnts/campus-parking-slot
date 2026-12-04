/* Phone notifications (Web Push). Loaded into the service worker that vite-plugin-pwa generates (workbox.importScripts). */

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'CampusPark'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/pwa-192x192.png',
      badge: '/badge-96x96.png', // monochrome: Android shows it in the status bar
      tag: data.tag || undefined,
      data: { url: data.url || '/dashboard' },
      lang: 'en',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/dashboard', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // Reuse an open CampusPark window when there is one.
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus()
          if ('navigate' in client) {
            try {
              await client.navigate(url)
            } catch {
              client.postMessage({ type: 'open-url', url })
            }
          }
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})

// The browser replaced the subscription (keys rotated or expired): tell the open app so it can re-register it.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      windows.forEach((client) => client.postMessage({ type: 'push-subscription-changed' }))
    }),
  )
})
