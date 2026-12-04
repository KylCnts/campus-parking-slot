import { useEffect, useSyncExternalStore } from 'react'
import { WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { useRegisterSW } from 'virtual:pwa-register/react'

const UPDATE_CHECK_MS = 60 * 60 * 1000

/** Registers the service worker and asks before switching to a new version. */
function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // An installed app can stay open for days: look for a new version every hour.
      if (registration) setInterval(() => registration.update().catch(() => {}), UPDATE_CHECK_MS)
    },
  })

  useEffect(() => {
    if (!needRefresh) return
    const id = toast('A new version of CampusPark is available.', {
      duration: Infinity,
      closeButton: false,
      action: { label: 'Refresh', onClick: () => updateServiceWorker(true) },
    })
    return () => {
      toast.dismiss(id)
    }
  }, [needRefresh, updateServiceWorker])

  return null
}

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

/** Parking data is never cached, so say plainly when it cannot be loaded. */
function OfflineBanner() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
  if (online) return null
  return (
    <div
      role="status"
      className="no-print bg-foreground text-background fixed inset-x-0 bottom-0 z-[60] flex items-center justify-center gap-2 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-center text-sm"
    >
      <WifiOff className="size-4 shrink-0" />
      You're offline. Live parking availability needs an internet connection.
    </div>
  )
}

/** A tapped phone notification asks an already-open window to show its page. */
function useNotificationLinks() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'open-url' && typeof e.data.url === 'string') {
        const url = new URL(e.data.url, location.origin)
        if (url.origin === location.origin) location.assign(url.href)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [])
}

export function PwaPrompts() {
  useNotificationLinks()
  return (
    <>
      {import.meta.env.PROD && <UpdatePrompt />}
      <OfflineBanner />
    </>
  )
}
