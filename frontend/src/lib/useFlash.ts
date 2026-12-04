import { useState } from 'react'

/** Briefly highlights slots that just changed (e.g. a recorded entry or exit). */
export function useFlash() {
  const [flash, setFlash] = useState<Set<string>>(new Set())
  const trigger = (slot?: string) => {
    if (!slot) return
    setFlash((f) => new Set(f).add(slot))
    setTimeout(
      () =>
        setFlash((f) => {
          const n = new Set(f)
          n.delete(slot)
          return n
        }),
      1200,
    )
  }
  return [flash, trigger] as const
}
