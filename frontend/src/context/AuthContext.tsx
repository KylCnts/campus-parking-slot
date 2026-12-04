import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api, setSessionExpiredHandler, tokens } from '@/lib/api'
import { forgetPushDevice } from '@/lib/push'
import type { Role, User } from '@/lib/types'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<User>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
  hasRole: (...roles: Role[]) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

// The last signed-in profile, so the installed app still opens when the server cannot be reached
// (no signal, or the backend is waking up). The server stays the authority: a rejected session still signs out.
const USER_CACHE = 'cp_user'

function cachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE)
    return raw ? (JSON.parse(raw) as User) : null
  } catch {
    return null
  }
}

function cacheUser(user: User | null) {
  try {
    if (user) localStorage.setItem(USER_CACHE, JSON.stringify(user))
    else localStorage.removeItem(USER_CACHE)
  } catch {
    /* storage full or blocked: the cache is only a convenience */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(() => !!tokens.refresh)

  const refreshUser = useCallback(async () => {
    const { data } = await api.get<User>('/auth/me/')
    setUser(data)
  }, [])

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setUser((prev) => {
        if (prev) toast.error('Your session has expired. Please sign in again.')
        return null
      })
    })
    if (!tokens.refresh) return
    api
      .get<User>('/auth/me/')
      .then(({ data }) => setUser(data))
      .catch((e) => {
        if (e.response?.status === 401) tokens.clear()
        else if (!e.response) setUser(cachedUser()) // offline: open with the last known profile
      })
      .finally(() => setLoading(false))
  }, [])

  // Keep the cached profile in step with the session.
  useEffect(() => {
    if (!loading) cacheUser(user)
  }, [user, loading])

  // Back online: confirm the session with the server again.
  useEffect(() => {
    const onOnline = () => {
      if (tokens.refresh) refreshUser().catch(() => {})
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [refreshUser])

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post('/auth/login/', { email, password })
    tokens.set(data.access, data.refresh)
    setUser(data.user)
    return data.user as User
  }, [])

  const logout = useCallback(async () => {
    await forgetPushDevice() // this device stops receiving the signed-out user's notifications
    try {
      await api.post('/auth/logout/', { refresh: tokens.refresh })
    } catch {
      /* token may already be invalid */
    }
    tokens.clear()
    setUser(null)
  }, [])

  const hasRole = useCallback((...roles: Role[]) => !!user && roles.includes(user.role), [user])

  const value = useMemo(() => ({ user, loading, login, logout, refreshUser, hasRole }), [user, loading, login, logout, refreshUser, hasRole])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
