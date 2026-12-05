import * as React from 'react'
import { cn } from '@/lib/utils'

const PHONE = '(max-width: 767.98px)'
const LAPTOP = '(min-width: 1280px)'

/**
 * Switches a `stack` table to cards on phones, and on tablets whenever its columns do not fit, so no column is hidden
 * off to the side on a touch screen. Laptops and desktops keep the normal table, scrolling sideways if it is wider.
 * It measures the table's natural width with the card layout briefly removed: all within one frame, so nothing flickers.
 */
function useFitsOrStacks(enabled: boolean) {
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const tableRef = React.useRef<HTMLTableElement>(null)
  const [stacked, setStacked] = React.useState(() => enabled && typeof window !== 'undefined' && window.matchMedia(PHONE).matches)

  React.useLayoutEffect(() => {
    const wrap = wrapRef.current
    const table = tableRef.current
    if (!enabled || !wrap || !table) return
    const check = () => {
      const had = table.classList.contains('table-stacked')
      if (had) table.classList.remove('table-stacked')
      const overflows = table.scrollWidth > wrap.clientWidth + 1
      if (had) table.classList.add('table-stacked')
      const stack = window.matchMedia(PHONE).matches || (overflows && !window.matchMedia(LAPTOP).matches)
      // Lets the pinned Actions column show its edge shadow only while the table actually scrolls sideways.
      wrap.toggleAttribute('data-overflow', !stack && overflows)
      setStacked(stack)
    }
    check()
    const resize = new ResizeObserver(check)
    resize.observe(wrap)
    // New rows (loading, paging, filtering) can change the width the columns need.
    const rows = new MutationObserver(check)
    rows.observe(table, { childList: true, subtree: true, characterData: true })
    return () => {
      resize.disconnect()
      rows.disconnect()
    }
  }, [enabled])

  return { wrapRef, tableRef, stacked }
}

/**
 * `stack` shows each row as a labelled card on phones, and on tablets when the table does not fit.
 * Give each cell a `label` so the value keeps its column name in the card layout.
 */
export function Table({ className, stack, ...props }: React.ComponentProps<'table'> & { stack?: boolean }) {
  const { wrapRef, tableRef, stacked } = useFitsOrStacks(!!stack)
  return (
    <div ref={wrapRef} className={cn('relative w-full overflow-x-auto', stack && 'table-wrap')}>
      <table ref={tableRef} className={cn('w-full caption-bottom text-sm', stacked && 'table-stacked', className)} {...props} />
    </div>
  )
}
export function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead className={cn('[&_tr]:border-b bg-muted/40', className)} {...props} />
}
export function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}
export function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return <tr className={cn('hover:bg-muted/40 border-b transition-colors', className)} {...props} />
}
export function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      className={cn('text-muted-foreground h-10 px-3 text-left align-middle text-xs font-semibold tracking-wide whitespace-nowrap uppercase', className)}
      {...props}
    />
  )
}
export function TableCell({ className, label, ...props }: React.ComponentProps<'td'> & { label?: string }) {
  return <td data-label={label ?? ''} className={cn('px-3 py-2.5 align-middle whitespace-nowrap', className)} {...props} />
}

/** Header of the row-actions column: pinned to the right edge so the actions never scroll out of reach. */
export function TableActionsHead({ className, children = 'Actions', ...props }: React.ComponentProps<'th'>) {
  return (
    <TableHead className={cn('table-actions text-right', className)} {...props}>
      {children}
    </TableHead>
  )
}

/** Row-actions cell, pinned with TableActionsHead. In the phone card layout it becomes the card's footer. */
export function TableActionsCell({ className, children, ...props }: React.ComponentProps<'td'>) {
  return (
    <TableCell className={cn('table-actions text-right max-md:justify-end max-md:border-t max-md:pt-2', className)} {...props}>
      <div className="inline-flex items-center justify-end gap-0.5">{children}</div>
    </TableCell>
  )
}
