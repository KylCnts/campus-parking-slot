import { useSyncExternalStore } from 'react'

/** Chrome / Edge / Samsung Internet fire this when the app can be installed. Not part of the TS DOM types yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** iPhone / iPad Safari has no install prompt: the user adds the app with Share → Add to Home Screen. */
export function isIosSafari() {
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
}

/** Call once at start-up, before React renders, so the event is never missed. */
export function listenForInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // show our own "Install app" button instead of the browser's mini-bar
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    installed = true
    emit()
  })
}

export type InstallMode = 'prompt' | 'ios' | null

function snapshot(): InstallMode {
  if (installed || isStandalone()) return null
  if (deferred) return 'prompt'
  return isIosSafari() ? 'ios' : null
}

/** 'prompt': the browser can install it now. 'ios': show Add to Home Screen steps. null: already installed or not possible. */
export function useInstallMode() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    snapshot,
    () => null,
  )
}

export async function promptInstall() {
  if (!deferred) return false
  const event = deferred
  deferred = null // a prompt can be shown only once
  emit()
  await event.prompt()
  const { outcome } = await event.userChoice
  return outcome === 'accepted'
}

/** Match the phone's status bar / title bar to the current theme. */
export function setThemeColor(dark: boolean) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0f18' : '#f9fafb')
}
