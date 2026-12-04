import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { EmptyState, LoadingRow, Pagination, SearchInput, SectionHeader } from '@/components/shared'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/form-controls'
import { Badge } from '@/components/ui/misc'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDebounced, useFetch } from '@/lib/hooks'
import type { AuditEntry, Paginated } from '@/lib/types'
import { fmtDateTime } from '@/lib/utils'

const SHORT = 6

/** A long list (e.g. every space of an event) shows its first few items; the rest open on request. */
function ListValue({ items }: { items: unknown[] }) {
  const [open, setOpen] = useState(false)
  if (items.length <= SHORT) return <>{items.join(', ')}</>
  return (
    <>
      {(open ? items : items.slice(0, SHORT)).join(', ')}{' '}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-primary font-medium whitespace-nowrap hover:underline">
        {open ? 'Show less' : `+${items.length - SHORT} more`}
      </button>
    </>
  )
}

function Values({ value }: { value: Record<string, unknown> | null }) {
  if (!value || !Object.keys(value).length) return <span className="text-muted-foreground">—</span>
  return (
    <dl className="space-y-0.5">
      {Object.entries(value).map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-1.5">
          <dt className="text-muted-foreground shrink-0">{k.replace(/_/g, ' ')}:</dt>
          <dd className="min-w-0 break-words">{Array.isArray(v) ? <ListValue items={v} /> : String(v ?? '—')}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function AuditTrail() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const q = useDebounced(search)
  const list = useFetch<Paginated<AuditEntry>>('/audit-trail/', { page, search: q, action, date_from: from, date_to: to, page_size: 15 })
  const actions = useFetch<string[]>('/audit-trail/actions/')

  return (
    <div>
      <SectionHeader description="A permanent record of administrative actions. Entries cannot be edited or deleted." />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:flex-wrap lg:items-center">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search admin, record, reason…" />
          <Select value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} className="lg:w-64" aria-label="Action">
            <option value="">All actions</option>
            {actions.data?.map((a) => <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>)}
          </Select>
          <div className="flex min-w-0 items-center gap-2">
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} aria-label="From date" className="min-w-0 flex-1" />
            <span className="text-muted-foreground text-sm">to</span>
            <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} aria-label="To date" className="min-w-0 flex-1" />
          </div>
        </div>
        <Table stack>
          <TableHeader>
            <TableRow>
              <TableHead>Date and time</TableHead>
              <TableHead>Administrator</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Affected record</TableHead>
              <TableHead>Previous value</TableHead>
              <TableHead>New value</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.loading && !list.data ? <LoadingRow cols={7} /> : list.data?.results.map((e) => (
              <TableRow key={e.id} className="align-top">
                <TableCell label="Date and time" className="text-muted-foreground align-top text-xs">{fmtDateTime(e.created_at)}</TableCell>
                <TableCell label="Administrator" className="align-top text-xs">
                  <div>
                    <p className="font-medium">{e.actor_name}</p>
                    <p className="text-muted-foreground break-all">{e.actor_email}</p>
                  </div>
                </TableCell>
                <TableCell label="Action" className="align-top"><Badge variant="secondary">{e.action.replace(/_/g, ' ')}</Badge></TableCell>
                <TableCell label="Affected record" className="max-w-52 align-top text-xs whitespace-normal">{e.target_label}</TableCell>
                <TableCell label="Previous value" className="max-w-60 min-w-44 align-top text-xs whitespace-normal"><Values value={e.previous_value} /></TableCell>
                <TableCell label="New value" className="max-w-60 min-w-44 align-top text-xs whitespace-normal"><Values value={e.new_value} /></TableCell>
                <TableCell label="Reason" className="max-w-52 align-top text-xs whitespace-normal">{e.reason || '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {list.data && !list.data.results.length && <EmptyState icon={ScrollText} title="No audit records found" />}
        <div className="pb-4 empty:hidden"><Pagination page={page} count={list.data?.count ?? 0} pageSize={15} onPage={setPage} /></div>
      </Card>
    </div>
  )
}
