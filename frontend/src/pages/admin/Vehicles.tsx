import { useState, type FormEvent } from 'react'
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CategoryBadge, ConfirmDialog, EmptyState, LoadingRow, Pagination, SearchInput, SectionHeader } from '@/components/shared'
import { VehicleColor, VehicleColorPicker } from '@/components/vehicle-color'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, Input, Label, Select, Switch } from '@/components/ui/form-controls'
import { Badge } from '@/components/ui/misc'
import { Table, TableActionsCell, TableActionsHead, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLiveRefresh } from '@/context/RealtimeContext'
import { api } from '@/lib/api'
import { useDebounced, useFetch, useMeta } from '@/lib/hooks'
import type { Paginated, User, Vehicle } from '@/lib/types'
import { apiError, fieldErrors, fmtDate } from '@/lib/utils'

function VehicleForm({ vehicle, onDone }: { vehicle: Vehicle | null; onDone: () => void }) {
  const meta = useMeta()
  const owners = useFetch<Paginated<User>>('/users/', { page_size: 500, role: '', ordering: 'full_name' })
  const [f, setF] = useState({
    plate_number: vehicle?.plate_number ?? '',
    owner: vehicle?.owner ? String(vehicle.owner) : '',
    owner_name: vehicle?.owner_name ?? '',
    category: vehicle?.category ?? 'STUDENT',
    vehicle_type: vehicle?.vehicle_type ?? 'CAR',
    color: vehicle?.color ?? '',
    brand_model: vehicle?.brand_model ?? '',
    is_active: vehicle?.is_active ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const memberOwners = owners.data?.results.filter((u) => u.role === 'STUDENT' || u.role === 'FACULTY') ?? []

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!f.color) return setErrors({ color: 'Select the vehicle color.' })
    setBusy(true)
    try {
      const body = { ...f, owner: f.owner ? Number(f.owner) : null }
      if (vehicle) await api.patch(`/vehicles/${vehicle.id}/`, body)
      else await api.post('/vehicles/', body)
      toast.success('Vehicle saved.')
      onDone()
    } catch (err) {
      setErrors(fieldErrors(err))
      toast.error(apiError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plate number" error={errors.plate_number}>
          <Input value={f.plate_number} onChange={set('plate_number')} className="uppercase" />
        </Field>
        <Field label="Linked account" error={errors.owner} hint="Leave empty for an unregistered owner.">
          <Select
            value={f.owner}
            onChange={(e) => {
              const u = memberOwners.find((x) => String(x.id) === e.target.value)
              setF({ ...f, owner: e.target.value, category: u ? (u.role as 'STUDENT' | 'FACULTY') : f.category })
            }}
          >
            <option value="">— None —</option>
            {memberOwners.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} ({u.role.toLowerCase()})
              </option>
            ))}
          </Select>
        </Field>
        {!f.owner && (
          <Field label="Owner name" error={errors.owner_name}>
            <Input value={f.owner_name} onChange={set('owner_name')} />
          </Field>
        )}
        <Field label="User category" error={errors.category}>
          <Select value={f.category} onChange={set('category')} disabled={!!f.owner}>
            <option value="STUDENT">Student Assistant</option>
            <option value="FACULTY">Faculty</option>
          </Select>
        </Field>
        <Field label="Vehicle type">
          <Select value={f.vehicle_type} onChange={set('vehicle_type')}>
            {meta?.vehicle_types.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Vehicle Brand / Model" error={errors.brand_model} className="sm:col-span-2">
          <Input value={f.brand_model} onChange={set('brand_model')} maxLength={100} placeholder="Honda Click 125i" />
        </Field>
        <Field label="Color" error={errors.color} className="sm:col-span-2">
          <VehicleColorPicker
            name="admin-vehicle-color"
            value={f.color}
            invalid={!!errors.color}
            onChange={(color) => {
              setF({ ...f, color })
              setErrors((prev) => ({ ...prev, color: '' }))
            }}
          />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Switch id="vactive" checked={f.is_active} onCheckedChange={(v) => setF({ ...f, is_active: v })} />
        <Label htmlFor="vactive">Allowed to park (active)</Label>
      </div>
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Save vehicle
        </Button>
      </DialogFooter>
    </form>
  )
}

export default function VehiclesPage() {
  const meta = useMeta()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [vtype, setVtype] = useState('')
  const q = useDebounced(search)
  const vehicles = useFetch<Paginated<Vehicle>>('/vehicles/', { page, search: q, category, vehicle_type: vtype, page_size: 12 })
  const [editing, setEditing] = useState<Vehicle | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Vehicle | null>(null)
  useLiveRefresh(() => vehicles.reload())

  return (
    <div>
      <SectionHeader
        description="All vehicles registered for campus parking."
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus /> Add vehicle
          </Button>
        }
      />
      <Card className="gap-0 py-0">
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:flex-wrap">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1) }} placeholder="Search plate, owner, ID, color…" />
          <Select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }} className="sm:w-44" aria-label="Category">
            <option value="">All categories</option>
            <option value="STUDENT">Student Assistant</option>
            <option value="FACULTY">Faculty</option>
          </Select>
          <Select value={vtype} onChange={(e) => { setVtype(e.target.value); setPage(1) }} className="sm:w-44" aria-label="Vehicle type">
            <option value="">All types</option>
            {meta?.vehicle_types.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
        <Table stack>
          <TableHeader>
            <TableRow>
              <TableHead>Vehicle</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Type and color</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="@max-[64rem]:hidden">Registered</TableHead>
              <TableActionsHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {vehicles.loading && !vehicles.data ? (
              <LoadingRow cols={7} />
            ) : (
              vehicles.data?.results.map((v) => (
                <TableRow key={v.id}>
                  <TableCell label="Vehicle" className="py-3">
                    <div className="max-md:text-right">
                      <p className="font-mono font-semibold">{v.plate_number}</p>
                      <p className="text-muted-foreground max-w-48 truncate text-xs" title={v.brand_model || undefined}>{v.brand_model || '—'}</p>
                    </div>
                  </TableCell>
                  <TableCell label="Owner">
                    <div className="max-md:text-right">
                      <p className="max-w-52 truncate" title={v.owner_display}>{v.owner_display}</p>
                      <p className="text-muted-foreground text-xs">{v.owner_id_number ?? (v.owner ? '' : 'Gate-registered')}</p>
                    </div>
                  </TableCell>
                  <TableCell label="Type and color">
                    <div className="grid gap-0.5 max-md:justify-items-end">
                      <span>{v.vehicle_type_display}</span>
                      <VehicleColor color={v.color} className="text-muted-foreground text-xs" />
                    </div>
                  </TableCell>
                  <TableCell label="Category">
                    <CategoryBadge category={v.category} />
                  </TableCell>
                  <TableCell label="Status">
                    {v.is_parked ? <Badge variant="occupied">Parked</Badge> : v.is_active ? <Badge variant="secondary">Off campus</Badge> : <Badge variant="inactive">Inactive</Badge>}
                  </TableCell>
                  <TableCell label="Registered" className="text-muted-foreground text-xs @max-[64rem]:hidden">{fmtDate(v.created_at)}</TableCell>
                  <TableActionsCell>
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => setEditing(v)} aria-label="Edit">
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon" className="text-destructive size-8" onClick={() => setDeleting(v)} aria-label="Delete">
                      <Trash2 />
                    </Button>
                  </TableActionsCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        {vehicles.data && !vehicles.data.results.length && <EmptyState title="No vehicles found" />}
        <div className="pb-4">
          <Pagination page={page} count={vehicles.data?.count ?? 0} pageSize={12} onPage={setPage} />
        </div>
      </Card>

      <Dialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.plate_number}` : 'Register vehicle'}</DialogTitle>
          </DialogHeader>
          {editing !== undefined && (
            <VehicleForm
              vehicle={editing}
              onDone={() => {
                setEditing(undefined)
                vehicles.reload()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete vehicle ${deleting?.plate_number}?`}
        description="Vehicles with parking history cannot be deleted; mark them inactive instead."
        destructive
        confirmLabel="Delete"
        onConfirm={async () => {
          try {
            await api.delete(`/vehicles/${deleting!.id}/`)
            toast.success('Vehicle deleted.')
            vehicles.reload()
          } catch (err) {
            toast.error(apiError(err))
          }
        }}
      />
    </div>
  )
}
