import { useState } from 'react'
import { Download, Share, SquarePlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { promptInstall, useInstallMode } from '@/lib/pwa'

/** "Install app" action: the browser's own install prompt, or Add to Home Screen steps on iPhone / iPad. */
export function useInstallApp() {
  const mode = useInstallMode()
  const [iosHelp, setIosHelp] = useState(false)

  const install = async () => {
    if (mode === 'ios') {
      setIosHelp(true)
      return
    }
    if (await promptInstall()) toast.success('CampusPark is being installed. Open it from your home screen or app list.')
  }

  const dialog = (
    <Dialog open={iosHelp} onOpenChange={setIosHelp}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Install CampusPark on your iPhone or iPad</DialogTitle>
          <DialogDescription>Add the app to your home screen to open it like any other app.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-3 text-sm">
          <li className="flex items-start gap-3">
            <span className="bg-primary/15 text-primary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">1</span>
            <span>
              Tap the <Share className="inline size-4 align-text-bottom" aria-label="Share" /> <strong>Share</strong> button in Safari's toolbar.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="bg-primary/15 text-primary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">2</span>
            <span>
              Choose <SquarePlus className="inline size-4 align-text-bottom" aria-hidden /> <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="bg-primary/15 text-primary flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">3</span>
            <span>Open CampusPark from your home screen and sign in once more.</span>
          </li>
        </ol>
        <DialogFooter>
          <Button onClick={() => setIosHelp(false)}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { canInstall: mode !== null, install, dialog, Icon: Download }
}
