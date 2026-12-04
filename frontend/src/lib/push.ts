import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { isIosSafari, isStandalone } from '@/lib/pwa'

/**
 * Phone notifications (Web Push) for student assistants and faculty. The switch is per device:
 * it is on when this browser or installed app holds a push subscription that the server knows about.
 */
export type PushState =
  | 'loading'
  | 'unavailable' // not set up on the server, or this account does not receive them
  | 'unsupported' // this browser cannot receive push
  | 'needs-install' // iPhone / iPad: only an app added to the home screen can receive push
  | 'denied' // the user blocked notifications for this site
  | 'off'
  | 'on'

const DISMISSED = 'cp_push_prompt_dismissed'

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function keyBytes(base64url: string) {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}

async function registration() {
  // The service worker exists only in a production build (npm run build / the deployed site).
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return null
  return navigator.serviceWorker.ready
}

async function currentSubscription() {
  if (!supported()) return null
  const reg = await registration()
  return reg ? reg.pushManager.getSubscription() : null
}

async function sendToServer(sub: PushSubscription) {
  await api.post('/push/subscribe/', sub.toJSON())
}

let config: Promise<{ available: boolean; public_key: string }> | null = null
function loadConfig() {
  config ??= api.get('/push/config/').then((r) => r.data).catch((e) => {
    config = null
    throw e
  })
  return config
}

/** Call on sign-out, before the tokens are cleared: this device stops receiving the previous user's notices. */
export async function forgetPushDevice() {
  try {
    const sub = await currentSubscription()
    if (!sub) return
    await api.post('/push/unsubscribe/', { endpoint: sub.endpoint }).catch(() => {})
    await sub.unsubscribe()
  } catch {
    /* sign-out must never fail because of notifications */
  } finally {
    config = null
  }
}

/** Where this device stands with phone notifications. */
async function checkDevice(): Promise<PushState> {
  try {
    const cfg = await loadConfig()
    if (!cfg.available) return 'unavailable'
    if (!supported()) return isIosSafari() && !isStandalone() ? 'needs-install' : 'unsupported'
    if (Notification.permission === 'denied') return 'denied'
    if (!(await navigator.serviceWorker.getRegistration())) return 'unsupported'
    const sub = await currentSubscription()
    if (sub && Notification.permission === 'granted') {
      await sendToServer(sub).catch(() => {}) // keep the server in step (another user may have used this device)
      return 'on'
    }
    return 'off'
  } catch {
    return 'unavailable'
  }
}

export function usePushNotifications() {
  const [state, setState] = useState<PushState>('loading')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => checkDevice().then(setState), [])

  useEffect(() => {
    let live = true
    checkDevice().then((s) => live && setState(s))
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'push-subscription-changed') refresh()
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      live = false
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [refresh])

  /** Must run from a tap: browsers only show the permission question after a user action. */
  const enable = useCallback(async () => {
    setBusy(true)
    try {
      const cfg = await loadConfig()
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off')
        return false
      }
      const reg = await registration()
      if (!reg) throw new Error('no service worker')
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.public_key) }))
      await sendToServer(sub)
      setState('on')
      return true
    } finally {
      setBusy(false)
    }
  }, [])

  const disable = useCallback(async () => {
    setBusy(true)
    try {
      await forgetPushDevice()
      setState('off')
    } finally {
      setBusy(false)
    }
  }, [])

  return { state, busy, enable, disable, refresh }
}

export function pushPromptDismissed() {
  try {
    return localStorage.getItem(DISMISSED) === '1'
  } catch {
    return true
  }
}

export function dismissPushPrompt() {
  try {
    localStorage.setItem(DISMISSED, '1')
  } catch {
    /* ignore */
  }
}
