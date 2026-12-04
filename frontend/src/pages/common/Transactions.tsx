import { useState } from 'react'
import { ArrowDown, ArrowUp, Ban, Download, Loader2, LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { CategoryBadge, EmptyState, LoadingRow, PageHeader, Pagination, SearchInput, StatusBadge } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/form-controls'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/context/AuthContext'
import { useLiveRefresh } from '@/context/RealtimeContext'
import { api } from '@/lib/api'
import { useDebounced, useFetch } from '@/lib/hooks'
import type { Paginated, Transaction } from '@/lib/types'
import { apiError, downloadCSV, fmtDateTime, fmtDuration } from '@/lib/utils'

const PAGE = 15

function ReleaseDialog({ txn, onClose, onDone }: { txn: Transaction; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await api.post(`/transactions/${txn.id}/release/`, { reason, confirmed_left: confirmed })
      toast.success(`${txn.slot_number} was released.`)
      onDone()
    } catch (err) {
      toast.error(apiError(err))
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Release {txn.slot_number}?</DialogTitle>
          <DialogDescription>Use this only after confirming with {txn.owner} that {txn.plate_number} has left and will not return.</DialogDescription>
        </DialogHeader>
        <Field label="Reason">
          <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I confirmed that the vehicle has left.
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button variant="destructive" disabled={busy || !confirmed || reason.trim().length < 5} onClick={submit}>{busy && <Loader2 className="animate-spin" />} Release space</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Common reasons a record is wrong; one tap fills the reason, which can still be edited. */
const CANCEL_REASONS = ['Wrong vehicle recorded', 'Wrong parking space recorded', 'Duplicate record', 'Recorded by mistake']

/** Cancel an incorrect record. The reason is required: it is saved on the record and in the audit trail. */
function CancelDialog({ txn, onClose, onDone }: { txn: Transaction; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = `TXN-${String(txn.id).padStart(6, '0')}`
  const valid = reason.trim().length >= 5
  const submit = async () => {
    setBusy(true)
    try {
      await api.post(`/transactions/${txn.id}/cancel/`, { reason: reason.trim() })
      toast.success(`${ref} cancelled. ${txn.slot_number} is now available.`)
      onDone()
    } catch (err) {
      toast.error(apiError(err))
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel {ref}?</DialogTitle>
          <DialogDescription>
            Use this to correct an incorrect record for {txn.plate_number} in {txn.slot_number}. The record is marked CANCELLED and the space is freed.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5" aria-label="Common reasons">
          {CANCEL_REASONS.map((r) => (
            <Button key={r} type="button" variant={reason === r ? 'secondary' : 'outline'} size="sm" className="h-auto min-h-8 py-1 whitespace-normal" onClick={() => setReason(r)}>
              {r}
            </Button>
          ))}
        </div>
        <Field label="Reason" hint="Saved on the record and in the audit trail.">
          <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this record wrong?" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Back</Button>
          <Button variant="destructive" disabled={busy || !valid} onClick={submit}>
            {busy && <Loader2 className="animate-spin" />} Cancel record
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A column header that sorts the table; the arrow shows the current direction. */
function SortHead({ field, ordering, onSort, children }: { field: string; ordering: string; onSort: (field: string) => void; children: React.ReactNode }) {
  return (
    <TableHead>
      <button className="hover:text-foreground inline-flex cursor-pointer items-center gap-1 uppercase" onClick={() => onSort(field)}>
        {children}
        {ordering === field ? <ArrowUp className="size-3" /> : ordering === `-${field}` ? <ArrowDown className="size-3" /> : null}
      </button>
    </TableHead>
  )
}

export default function Transactions() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'ADMIN'
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [ordering, setOrdering] = useState('-entry_time')
  const [cancelling, setCancelling] = useState<Transaction | null>(null)
  const [releasing, setReleasing] = useState<Transaction | null>(null)
  const q = useDebounced(search)
  const params = { page, search: q, status, category, date_from: from, date_to: to, ordering, page_size: PAGE }
  const list = useFetch<Paginated<Transaction>>('/transactions/', params)
  useLiveRefresh(() => list.reload())

  const sortBy = (field: string) => {
    setOrdering((o) => (o === field ? `-${field}` : o === `-${field}` ? field : `-${field}`))
    setPage(1)
  }
  const reset = (fn: (v: string) => void) => (v: string) => {
    fn(v)
    setPage(1)
  }

  const exportAll = async () => {
    try {
      const { data } = await api.get<Paginated<Transaction>>('/transactions/', { params: { ...params, page: 1, page_size: 500 } })
      downloadCSV(
        'parking-transactions.csv',
        data.results.map((t) => ({
          'Transaction ID': `TXN-${String(t.id).padStart(6, '0')}`,
          'Plate Number': t.plate_number,
          Owner: t.owner,
          Category: t.category_display,
          'Parking Space': t.slot_number,
          Area: t.area_name,
          'Entry Time': fmtDateTime(t.entry_time),
          'Exit Time': t.exit_time ? fmtDateTime(t.exit_time) : '',
          Status: t.status,
          'Entry Recorded By': t.entry_recorded_by_name ?? '',
          'Exit Recorded By': t.exit_recorded_by_name ?? '',
        })),
      )
    } catch (err) {
      toast.error(apiError(err))
    }
  }

  return (
    <div>
      <PageHeader
        title="Parking Transactions"
        description="Every recorded vehicle entry and exit."
        actions={
          <Button variant="outline" onClick={exportAll} disabled={!list.data?.count}>
            <Download /> Export CSV
          </Button>
        }
      />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-3 border-b p-4 xl:flex-row xl:items-center">
          <SearchInput value={search} onChange={reset(setSearch)} placeholder="Search plate, owner, slot…" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Select value={status} onChange={(e) => reset(setStatus)(e.target.value)}>
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            <Select value={category} onChange={(e) => reset(setCategory)(e.target.value)}>
              <option value="">All categories</option>
              <option value="STUDENT">Student Assistant</option>
              <option value="FACULTY">Faculty</option>
            </Select>
            <Input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} aria-label="From date" title="Entry date from" />
            <Input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} aria-label="To date" title="Entry date to" />
            {/* Column headers (which sort the table) are hidden on phones, so sorting is offered here instead. */}
            <Select value={ordering} onChange={(e) => reset(setOrdering)(e.target.value)} aria-label="Sort" className="col-span-2 md:hidden">
              <option value="-entry_time">Newest entry first</option>
              <option value="entry_time">Oldest entry first</option>
              <option value="-exit_time">Latest exit first</option>
              <option value="vehicle__plate_number">Plate (A–Z)</option>
              <option value="space__slot_number">Space (A–Z)</option>
              <option value="status">Status</option>
              <option value="-id">Transaction ID (newest)</option>
            </Select>
          </div>
        </div>
        <Table stack>
          <TableHeader>
            <TableRow>
              <SortHead ordering={ordering} onSort={sortBy} field="id">Txn ID</SortHead>
              <SortHead ordering={ordering} onSort={sortBy} field="vehicle__plate_number">Plate</SortHead>
              <TableHead>Owner</TableHead>
              <TableHead>Category</TableHead>
              <SortHead ordering={ordering} onSort={sortBy} field="space__slot_number">Space</SortHead>
              <SortHead ordering={ordering} onSort={sortBy} field="entry_time">Entry</SortHead>
              <SortHead ordering={ordering} onSort={sortBy} field="exit_time">Exit</SortHead>
              <TableHead>Est. departure</TableHead>
              <TableHead>Duration</TableHead>
              <SortHead ordering={ordering} onSort={sortBy} field="status">Status</SortHead>
              <TableHead>Recorded by</TableHead>
              {isAdmin && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.loading && !list.data ? (
              <LoadingRow cols={12} />
            ) : (
              list.data?.results.map((t) => (
                <TableRow key={t.id}>
                  <TableCell label="Txn ID" className="font-mono text-xs">TXN-{String(t.id).padStart(6, '0')}</TableCell>
                  <TableCell label="Plate" className="font-mono font-semibold">{t.plate_number}</TableCell>
                  <TableCell label="Owner">{t.owner}</TableCell>
                  <TableCell label="Category">
                    <CategoryBadge category={t.category} />
                  </TableCell>
                  <TableCell label="Space">{t.slot_number}</TableCell>
                  <TableCell label="Entry" className="text-xs">{fmtDateTime(t.entry_time)}</TableCell>
                  <TableCell label="Exit" className="text-xs">{fmtDateTime(t.exit_time)}</TableCell>
                  <TableCell label="Est. departure" className="text-xs">{fmtDateTime(t.estimated_departure)}</TableCell>
                  <TableCell label="Duration">{fmtDuration(t.duration_minutes)}</TableCell>
                  <TableCell label="Status">
                    <StatusBadge status={t.status} />
                  </TableCell>
                  <TableCell label="Recorded by" className="text-muted-foreground text-xs">
                    <span>
                      {t.entry_recorded_by_name ?? '—'}
                      {t.exit_recorded_by_name && ` / ${t.exit_recorded_by_name}`}
                    </span>
                  </TableCell>
                  {isAdmin && (
                    <TableCell className="max-md:justify-end">
                      {t.status === 'ACTIVE' && (
                        <Button variant="ghost" size="sm" onClick={() => setReleasing(t)} title="Release after confirming the vehicle left">
                          <LogOut /> Release
                        </Button>
                      )}
                      {t.status === 'ACTIVE' && (
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelling(t)} title="Cancel an incorrect record">
                          <Ban /> Cancel
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        {list.data && !list.data.results.length && <EmptyState title="No transactions found" description="Try changing the filters." />}
        <div className="pb-4">
          <Pagination page={page} count={list.data?.count ?? 0} pageSize={PAGE} onPage={setPage} />
        </div>
      </Card>
      {releasing && <ReleaseDialog txn={releasing} onClose={() => setReleasing(null)} onDone={() => { setReleasing(null); list.reload() }} />}
      {cancelling && <CancelDialog txn={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); list.reload() }} />}
    </div>
  )
}
