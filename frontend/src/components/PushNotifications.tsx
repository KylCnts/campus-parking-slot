import { useState } from 'react'
import { BellRing, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label, Switch } from '@/components/ui/form-controls'
import { dismissPushPrompt, pushPromptDismissed, usePushNotifications, type PushState } from '@/lib/push'
import { useInstallApp } from '@/lib/useInstallApp'

const WHAT = 'Event parking notices, the event-day reminder, and when your parking session is about to end.'

const HINT: Partial<Record<PushState, string>> = {
  'needs-install': 'On iPhone and iPad, phone notifications work only in the installed app. Add CampusPark to your home screen, open it from there, then turn this on.',
  denied: 'Notifications are blocked for CampusPark. Allow them in your browser or phone settings (Site settings → Notifications), then come back here.',
  unsupported: 'This browser cannot receive phone notifications. Try Chrome, Edge or Samsung Internet on Android, or install the app on iPhone.',
}

function useToggle() {
  const push = usePushNotifications()
  const turnOn = async () => {
    try {
      if (await push.enable()) toast.success('Phone notifications are on for this device.')
      else toast.error('Notifications were not allowed, so they stay off.')
    } catch {
      toast.error('Phone notifications could not be turned on. Check your connection and try again.')
    }
  }
  const turnOff = async () => {
    await push.disable()
    toast.success('Phone notifications are off for this device.')
  }
  return { ...push, turnOn, turnOff }
}

/** Account Settings: the one on/off switch, for this device. */
export function PushSettingsCard() {
  const push = useToggle()
  const install = useInstallApp()
  if (push.state === 'unavailable' || push.state === 'loading') return null
  const hint = HINT[push.state]
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Phone notifications</CardTitle>
        <CardDescription>{WHAT} Email notices keep coming either way.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-start gap-3">
          <Switch
            id="push-switch"
            checked={push.state === 'on'}
            disabled={push.busy || !!hint}
            onCheckedChange={(v) => (v ? push.turnOn() : push.turnOff())}
          />
          <div className="grid gap-1">
            <Label htmlFor="push-switch">Send notifications to this device {push.busy && <Loader2 className="ml-1 inline size-3.5 animate-spin" />}</Label>
            <p className="text-muted-foreground text-xs">Turn it on separately on each phone or computer you use.</p>
          </div>
        </div>
        {hint && <p className="bg-muted rounded-md px-3 py-2 text-sm">{hint}</p>}
        {push.state === 'needs-install' && install.canInstall && (
          <Button type="button" variant="outline" onClick={install.install}>
            <install.Icon /> How to install
          </Button>
        )}
        {install.dialog}
      </CardContent>
    </Card>
  )
}

/** Dashboard: a one-time invitation, shown only while notifications can still be turned on with one tap. */
export function PushPromptCard() {
  const push = useToggle()
  const [hidden, setHidden] = useState(pushPromptDismissed)
  if (hidden || push.state !== 'off' || Notification.permission !== 'default') return null
  const close = () => {
    dismissPushPrompt()
    setHidden(true)
  }
  return (
    <div role="region" aria-label="Phone notifications" className="border-primary/30 bg-primary/5 relative flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center">
      <div className="bg-primary/15 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
        <BellRing className="size-5" />
      </div>
      <div className="min-w-0 flex-1 pr-8 sm:pr-0">
        <p className="font-medium">Get phone notifications</p>
        <p className="text-muted-foreground text-sm">{WHAT}</p>
      </div>
      <div className="flex gap-2">
        <Button
          disabled={push.busy}
          onClick={async () => {
            await push.turnOn()
            close()
          }}
        >
          {push.busy && <Loader2 className="animate-spin" />} Turn on
        </Button>
        <Button variant="ghost" onClick={close}>
          Not now
        </Button>
      </div>
      <button type="button" onClick={close} aria-label="Dismiss" className="text-muted-foreground hover:text-foreground absolute top-3 right-3 cursor-pointer rounded-md p-1 sm:hidden">
        <X className="size-4" />
      </button>
    </div>
  )
}
