import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Meta } from './types'

/** Fetch a GET endpoint, re-fetching when params change. `reload` re-runs it silently. */
export function useFetch<T>(url: string | null, params?: Record<string, unknown>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify(params ?? {})
  const request = url ? `${url}?${key}` : null
  // Loading = the current address and filters have not been answered yet. Silent reloads keep showing the data.
  const [answered, setAnswered] = useState<string | null>(null)
  const loading = !!request && answered !== request
  const seq = useRef(0)

  const load = useCallback(() => {
    if (!url) return Promise.resolve()
    const id = ++seq.current
    const current = () => id === seq.current // a newer request (other filters) wins
    return api
      .get<T>(url, { params: JSON.parse(key) })
      .then(
        (res) => {
          if (!current()) return
          setData(res.data)
          setError(null)
        },
        (e) => {
          if (current()) setError((e as Error).message)
        },
      )
      .finally(() => {
        if (current()) setAnswered(`${url}?${key}`)
      })
  }, [url, key])

  useEffect(() => {
    load()
  }, [load])

  const reload = load
  return { data, loading, error, reload, setData }
}

let metaCache: Promise<Meta> | null = null
export function useMeta() {
  const [meta, setMeta] = useState<Meta | null>(null)
  useEffect(() => {
    metaCache ??= api.get<Meta>('/meta/').then((r) => r.data)
    metaCache.then(setMeta).catch(() => (metaCache = null))
  }, [])
  return meta
}

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/** The current time, refreshed every `ms` so relative times ("2m ago") and durations stay current. */
export function useTick(ms = 15000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
