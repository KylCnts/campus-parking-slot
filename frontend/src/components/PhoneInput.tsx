import { useLayoutEffect, useRef, type ChangeEvent } from 'react'
import { cn } from '@/lib/utils'
import { groupPhDigits, toPhDigits } from '@/lib/phone'

/**
 * Philippine mobile number input. A fixed +63 prefix, digits only, grouped as "917 123 4567" while typing.
 * `value` and `onChange` use the 10 national digits ("9171234567"); convert with phDigitsToApi() to send it.
 * Pasting 09171234567 or +63 917 123 4567 works too.
 */
export function PhoneInput({
  value,
  onChange,
  id,
  invalid,
  className,
  ...rest
}: {
  value: string
  onChange: (digits: string) => void
  id?: string
  invalid?: boolean
  className?: string
  'aria-describedby'?: string
  autoFocus?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const caretDigits = useRef<number | null>(null)

  // Keep the caret after the same digit once spaces are added or removed.
  useLayoutEffect(() => {
    const el = input.current
    if (!el || caretDigits.current === null || document.activeElement !== el) return
    let seen = 0
    let pos = 0
    while (pos < el.value.length && seen < caretDigits.current) {
      if (/\d/.test(el.value[pos])) seen++
      pos++
    }
    el.setSelectionRange(pos, pos)
    caretDigits.current = null
  }, [value])

  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    const caret = e.target.selectionStart ?? raw.length
    const next = toPhDigits(raw)
    const typedBefore = raw.slice(0, caret).replace(/\D/g, '').length
    // A leading 0 or 63 that toPhDigits removed shifts the caret too.
    caretDigits.current = Math.max(0, Math.min(next.length, typedBefore - (raw.replace(/\D/g, '').length - next.length)))
    onChange(next)
  }

  return (
    <div
      className={cn(
        'border-input dark:bg-input/30 bg-card flex h-9 w-full min-w-0 items-center rounded-md border shadow-xs transition-[color,box-shadow]',
        'focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]',
        invalid && 'border-destructive ring-destructive/20',
        className,
      )}
    >
      <span className="text-muted-foreground flex h-full items-center border-r px-3 text-base tabular-nums select-none sm:text-sm" aria-hidden="true">
        +63
      </span>
      <input
        ref={input}
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="917 123 4567"
        value={groupPhDigits(value)}
        onChange={change}
        aria-invalid={invalid || undefined}
        aria-label={id ? undefined : 'Mobile number'}
        className="placeholder:text-muted-foreground h-full w-full min-w-0 bg-transparent px-3 text-base tabular-nums outline-none sm:text-sm"
        {...rest}
      />
    </div>
  )
}
