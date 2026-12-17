import { useState, type FormEvent } from 'react'
import { Archive, Loader2, Mail, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, Input, Textarea } from '@/components/ui/form-controls'
import { api } from '@/lib/api'
import { apiError } from '@/lib/utils'

export type DeleteTarget = {
  id: number
  full_name: string
  email: string
  plate_number?: string | null
  has_parking_history?: boolean
  /** PENDING accounts also lose their unreviewed registration and School ID photo. */
  pending?: boolean
}

/**
 * Permanent deletion, confirmed by typing the account's email. Offers Archive as the safer choice
 * when the caller can archive this account.
 */
export function DeleteAccountDialog({
  target,
  onClose,
  onDeleted,
  onArchiveInstead,
  defaultNotify = true,
}: {
  target: DeleteTarget
  onClose: () => void
  onDeleted: () => void
  onArchiveInstead?: () => void
  /** Off for spam or fake registrations: emailing them wastes the email quota and confirms the address works. */
  defaultNotify?: boolean
}) {
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [notify, setNotify] = useState(defaultNotify)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const matches = typed.trim().toLowerCase() === target.email.toLowerCase()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const tooShort = reason.trim().length < 5
    if (tooShort) setReasonError('Enter the reason for deleting this account.')
    if (!matches) setError('Type the email address exactly as shown.')
    if (tooShort || !matches) return
    setBusy(true)
    try {
      const { data } = await api.delete(`/users/${target.id}/`, { data: { reason: reason.trim(), notify } })
      const plates: string[] = data?.plates ?? []
      const txns = Number(data?.deleted_transactions ?? 0)
      const notes = [
        data?.emailed ? `${target.email} was emailed.` : '',
        txns ? `${txns} parking ${txns === 1 ? 'record' : 'records'} removed.` : '',
        plates.length ? `Plate ${plates.join(', ')} can be registered again.` : '',
      ]
      toast.success(`${target.full_name}'s account was deleted.`, { description: notes.filter(Boolean).join(' ') || undefined })
      onDeleted()
    } catch (err) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fieldReason = (err as any)?.response?.data?.reason
      if (fieldReason) setReasonError(String(Array.isArray(fieldReason) ? fieldReason[0] : fieldReason))
      else setError(apiError(err, 'The account could not be deleted.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="bg-destructive/10 text-destructive mb-1 flex size-10 items-center justify-center rounded-full">
            <TriangleAlert className="size-5" />
          </div>
          <DialogTitle>Permanently delete {target.full_name}?</DialogTitle>
          <DialogDescription>This cannot be undone.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 font-medium">Removed</p>
              <ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
                <li>The account and sign-in</li>
                <li>Notifications and phone alerts</li>
                {target.has_parking_history && <li>All parking history records</li>}
                {target.pending && <li>The registration and School ID photo</li>}
                {target.plate_number && (
                  <li>
                    Registered vehicle <span className="text-foreground font-mono">{target.plate_number}</span> (plate can be registered again)
                  </li>
                )}
              </ul>
            </div>
            <div>
              <p className="mb-1 font-medium">Kept for records</p>
              <ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
                <li>Audit trail entry of this deletion</li>
                <li>Activity log</li>
                <li>Past ID review decisions</li>
              </ul>
            </div>
          </div>

          {onArchiveInstead && (
            <div className="bg-muted flex items-start gap-3 rounded-md p-3">
              <Archive className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              <div className="flex-1">
                <p className="font-medium">{target.has_parking_history ? 'Need to keep their parking history?' : 'Did they just leave campus?'}</p>
                <p className="text-muted-foreground text-xs">Archive stops sign-in but keeps the account and its parking records, and it can be restored later.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={onArchiveInstead}>
                Archive
              </Button>
            </div>
          )}

          <Field label="Reason" htmlFor="delete-reason" error={reasonError} hint={notify ? 'Included in the email to the user and saved in the audit trail.' : 'Saved in the audit trail.'}>
            <Textarea
              id="delete-reason"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                setReasonError('')
              }}
              placeholder="e.g. Duplicate of another account"
              aria-invalid={!!reasonError}
            />
          </Field>

          <label className="flex cursor-pointer items-start gap-2.5">
            <input type="checkbox" className="accent-primary mt-0.5 size-4 shrink-0" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Mail className="size-3.5" /> Email {target.full_name.split(' ')[0]} about this
              </span>
              <span className="text-muted-foreground block text-xs">
                {defaultNotify ? 'Tells them their account was deleted, with the reason above.' : 'Usually left off for spam or fake registrations.'}
              </span>
            </span>
          </label>

          <Field label={`Type ${target.email} to confirm`} htmlFor="delete-confirm" error={error}>
            <Input
              id="delete-confirm"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                setError('')
              }}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={target.email}
              aria-invalid={!!error}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!matches || busy}>
              {busy && <Loader2 className="animate-spin" />} Delete permanently
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
