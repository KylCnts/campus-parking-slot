import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Loader2, Search } from 'lucide-react'
import { CategoryBadge } from '@/components/shared'
import { VehicleColor } from '@/components/vehicle-color'
import { api } from '@/lib/api'
import type { Transaction, Vehicle } from '@/lib/types'
import { apiError, cn } from '@/lib/utils'
import { useMeta } from '@/lib/hooks'
import { plateKey } from '@/lib/plate'

export type PlateMatch = { vehicle: Vehicle; active_transaction: Transaction | null; match?: 'exact' | 'prefix' | 'contains' }


/** The plate with the typed characters in bold, wherever they appear and however they were spaced. */
function Highlighted({ plate, typed }: { plate: string; typed: string }) {
  const want = plateKey(typed)
  const key = plateKey(plate)
  const at = want ? key.indexOf(want) : -1
  if (at < 0) return <>{plate}</>
  // Map positions in the letters-and-digits form back to positions in the plate as written.
  const marks = new Set<number>()
  let k = 0
  for (let i = 0; i < plate.length; i++) {
    if (!/[A-Za-z0-9]/.test(plate[i])) continue
    if (k >= at && k < at + want.length) marks.add(i)
    k++
  }
  return (
    <>
      {[...plate].map((ch, i) => (
        <span key={i} className={marks.has(i) ? 'text-primary' : 'text-foreground/55'}>
          {ch}
        </span>
      ))}
    </>
  )
}

/**
 * Plate number input with suggestions from the first character typed. Spaces, dashes and case do not matter,
 * and digits alone work ("1234"). Each suggestion shows the owner, color and model so the guard can match the
 * physical vehicle. `status` greys out a suggestion that cannot be chosen here and says why.
 */
export function PlateCombobox({
  id,
  value,
  onChange,
  onPick,
  onResults,
  onEnter,
  status,
  sort,
  placeholder = 'e.g. ABC 1234',
  autoFocus,
  className,
  inputClassName,
  label,
  listClassName,
  autoPickExact,
}: {
  id?: string
  value: string
  onChange: (text: string) => void
  onPick: (m: PlateMatch) => void
  /** Every search result, e.g. to pick an exact match automatically. */
  onResults?: (results: PlateMatch[], query: string) => void
  /** Enter with no suggestion highlighted. */
  onEnter?: (text: string) => void
  status?: (m: PlateMatch) => { disabled?: boolean; note?: ReactNode; tone?: 'parked' | 'muted' } | null
  sort?: (a: PlateMatch, b: PlateMatch) => number
  placeholder?: string
  autoFocus?: boolean
  className?: string
  inputClassName?: string
  label?: string
  listClassName?: string
  /** Choose the vehicle by itself when the full plate was typed and only that vehicle matches. */
  autoPickExact?: boolean
}) {
  const auto = useId()
  const inputId = id ?? auto
  const listId = `${inputId}-list`
  const [results, setResults] = useState<PlateMatch[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [searched, setSearched] = useState('')
  const seq = useRef(0)
  const skipNext = useRef(false)
  const meta = useMeta()
  const typeLabel = (t: string) => meta?.vehicle_types.find((o) => o.value === t)?.label ?? t

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false // the text was set by choosing a suggestion: no new search
      return
    }
    const want = plateKey(value)
    const id = ++seq.current
    if (!want) return // cleared in the input's onChange
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get<{ query: string; results: PlateMatch[] }>('/vehicles/lookup/', { params: { plate: value, limit: 8 } })
        if (id !== seq.current) return
        const list = sort ? [...data.results].sort(sort) : data.results
        setResults(list)
        setSearched(want)
        setError('')
        setActive(list.findIndex((r) => !status?.(r)?.disabled))
        onResults?.(list, want)
        const only = list.length === 1 ? list[0] : null
        if (autoPickExact && only && plateKey(only.vehicle.plate_number) === want && !status?.(only)?.disabled) choose(only)
      } catch (err) {
        if (id === seq.current) setError(apiError(err))
      } finally {
        if (id === seq.current) setLoading(false)
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps

  function choose(m: PlateMatch) {
    if (status?.(m)?.disabled) return
    skipNext.current = true
    onChange(m.vehicle.plate_number)
    setOpen(false)
    onPick(m)
  }

  const move = (step: number) => {
    if (!results.length) return
    let i = active
    for (let n = 0; n < results.length; n++) {
      i = (i + step + results.length) % results.length
      if (!status?.(results[i])?.disabled) break
    }
    setActive(i)
    document.getElementById(`${inputId}-opt-${i}`)?.scrollIntoView({ block: 'nearest' })
  }

  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      move(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        e.stopPropagation() // close the list, not the dialog around it
        setOpen(false)
      }
    } else if (e.key === 'Enter') {
      const m = open ? results[active] : undefined
      if (m && !status?.(m)?.disabled) {
        e.preventDefault()
        choose(m)
      } else if (onEnter) {
        e.preventDefault()
        setOpen(false)
        onEnter(value)
      }
    }
  }

  const showList = open && !!plateKey(value) && (results.length > 0 || (!loading && searched === plateKey(value)) || !!error)

  return (
    <div className={cn('relative', className)}>
      <div className="relative">
        <input
          id={inputId}
          role="combobox"
          aria-label={label}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${inputId}-opt-${active}` : undefined}
          value={value}
          onChange={(e) => {
            const text = e.target.value
            onChange(text)
            setOpen(true)
            if (plateKey(text)) {
              setLoading(true)
            } else {
              seq.current++ // drop any search still on its way
              setResults([])
              setLoading(false)
              setSearched('')
              setError('')
            }
          }}
          onFocus={() => plateKey(value) && setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={keyDown}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          className={cn(
            'border-input placeholder:text-muted-foreground dark:bg-input/30 bg-card h-9 w-full min-w-0 rounded-md border px-3 pr-9 font-mono text-base uppercase shadow-xs outline-none placeholder:font-sans placeholder:normal-case',
            'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            inputClassName,
          )}
        />
        <span className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center">
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
        </span>
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching registered vehicles"
          // Keep focus in the input while tapping a suggestion, so the tap is not lost to the blur.
          onMouseDown={(e) => e.preventDefault()}
          className={cn('bg-popover text-popover-foreground absolute top-full right-0 left-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-md border p-1 shadow-lg', listClassName)}
        >
          {error && <li className="text-destructive px-3 py-2 text-sm">{error}</li>}
          {!error && !results.length && (
            <li className="text-muted-foreground px-3 py-2 text-sm">
              No registered vehicle matches <span className="text-foreground font-mono font-semibold">{value.trim().toUpperCase()}</span>.
            </li>
          )}
          {results.map((m, i) => {
            const v = m.vehicle
            const st = status?.(m) ?? null
            return (
              <li
                key={v.id}
                id={`${inputId}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={st?.disabled || undefined}
                onClick={() => choose(m)}
                onMouseMove={() => !st?.disabled && i !== active && setActive(i)}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-sm px-3 py-2.5 text-sm',
                  i === active && !st?.disabled && 'bg-accent',
                  st?.disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-bold tracking-wide">
                      <Highlighted plate={v.plate_number} typed={value} />
                    </span>
                    {v.owner && <CategoryBadge category={v.category} />}
                  </div>
                  <p className="truncate">{v.owner_display}</p>
                  <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
                    <VehicleColor color={v.color} className="shrink-0" />
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{v.brand_model || typeLabel(v.vehicle_type)}</span>
                  </p>
                  {st?.note && (
                    <p className={cn('mt-1 text-xs', st.tone === 'parked' ? 'text-occupied font-medium' : 'text-muted-foreground')}>{st.note}</p>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
