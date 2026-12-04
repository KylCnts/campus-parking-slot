import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  Car,
  CarFront,
  DoorOpen,
  ClipboardList,
  FileBarChart,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  Map,
  Menu,
  Moon,
  ParkingSquare,
  ScrollText,
  Settings,
  Sun,
  User as UserIcon,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuth } from '@/context/AuthContext'
import { useRealtime } from '@/context/RealtimeContext'
import { api } from '@/lib/api'
import { setThemeColor } from '@/lib/pwa'
import type { Role } from '@/lib/types'
import { cn } from '@/lib/utils'
import { useInstallApp } from '@/lib/useInstallApp'
import { LiveIndicator } from './shared'

type NavItem = { to: string; label: string; icon: LucideIcon }
type NavGroup = { title?: string; items: NavItem[] }

const NAV: Record<Role, NavGroup[]> = {
  ADMIN: [
    {
      items: [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        // Live map, vehicle entry, vehicle exit (plate search) and the parked-vehicles list share one page.
        { to: '/parking-map', label: 'Parking Map & Gate', icon: Map },
        { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      ],
    },
    {
      title: 'Management',
      items: [
        { to: '/parking-spaces', label: 'Manage Parking Slots', icon: ParkingSquare },
        { to: '/event-parking', label: 'Event Parking', icon: CalendarClock },
        // ID Verification, Users and Vehicles are tabs of one page.
        { to: '/user-management', label: 'User Management', icon: Users },
        { to: '/transactions', label: 'Transactions', icon: ClipboardList },
      ],
    },
    {
      title: 'Monitoring',
      items: [
        { to: '/reports', label: 'Reports', icon: FileBarChart },
        { to: '/email-history', label: 'Email History', icon: Mail },
        // Audit Trail and Activity Logs are tabs of one page.
        { to: '/logs', label: 'Logs & Audit', icon: ScrollText },
        { to: '/settings', label: 'Parking Settings', icon: Settings },
      ],
    },
  ],
  STUDENT: [
    {
      items: [
        { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/my-parking', label: 'My Parking', icon: CarFront },
        { to: '/parking-map', label: 'Parking Spaces', icon: Map },
        { to: '/my-vehicle', label: 'My Vehicle', icon: Car },
        { to: '/guidelines', label: 'Parking Guidelines', icon: BookOpen },
      ],
    },
  ],
  FACULTY: [],
}
NAV.FACULTY = NAV.STUDENT

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin / Security Guard',
  STUDENT: 'Student Assistant',
  FACULTY: 'Faculty Member',
}

function useTheme() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('cp_theme') === 'dark'
    } catch {
      return false
    }
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    setThemeColor(dark)
    try {
      localStorage.setItem('cp_theme', dark ? 'dark' : 'light')
    } catch {
      /* ignore */
    }
  }, [dark])
  return [dark, setDark] as const
}

function Sidebar({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <div className="bg-sidebar text-sidebar-foreground flex h-full flex-col">
      <Link to="/dashboard" onClick={onNavigate} className="flex items-center gap-2.5 px-5 py-5">
        <div className="bg-primary flex size-9 items-center justify-center rounded-lg text-white">
          <ParkingSquare className="size-5" />
        </div>
        <div className="leading-tight">
          <p className="font-semibold text-white">CampusPark</p>
          <p className="text-sidebar-foreground/70 text-xs">Parking Monitoring</p>
        </div>
      </Link>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {NAV[role].map((g, i) => (
          <div key={i}>
            {g.title && <p className="text-sidebar-foreground/50 mb-1.5 px-3 text-[11px] font-semibold tracking-wider uppercase">{g.title}</p>}
            <div className="space-y-0.5">
              {g.items.map((it) => (
                <NavLink
                  key={it.to}
                  to={it.to}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      isActive ? 'bg-sidebar-accent font-medium text-white' : 'hover:bg-sidebar-accent/60 hover:text-white',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <it.icon className={cn('size-4', isActive && 'text-sidebar-primary')} />
                      {it.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
    </div>
  )
}

export default function AppLayout() {
  const { user, logout } = useAuth()
  const { unread, setUnread } = useRealtime()
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useTheme()
  const installApp = useInstallApp()
  const nav = useNavigate()
  const loc = useLocation()

  useEffect(() => {
    api
      .get('/notifications/', { params: { page_size: 1 } })
      .then((r) => setUnread(r.data.unread))
      .catch(() => {})
  }, [loc.pathname, setUnread])

  // Mobile menu: close when the page changes, close on Escape, and stop the page behind it from scrolling.
  const [menuPath, setMenuPath] = useState(loc.pathname)
  if (menuPath !== loc.pathname) {
    setMenuPath(loc.pathname)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!user) return null
  const initials = user.full_name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="flex min-h-screen">
      <aside className="no-print fixed inset-y-0 left-0 hidden w-64 lg:block">
        <Sidebar role={user.role} />
      </aside>
      {open && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Main menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div id="mobile-menu" className="bg-sidebar absolute inset-y-0 left-0 w-72 max-w-[85vw] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-xl">
            <Sidebar role={user.role} onNavigate={() => setOpen(false)} />
            <button
              className="absolute top-[calc(1rem+env(safe-area-inset-top))] right-2 flex size-9 cursor-pointer items-center justify-center rounded-md text-white/70 hover:text-white focus-visible:ring-[3px] focus-visible:ring-white/40 focus-visible:outline-none"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              autoFocus
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="no-print bg-background/85 sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] backdrop-blur sm:gap-3 sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))]">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-controls="mobile-menu">
            <Menu />
          </Button>
          <div className="hidden sm:block">
            <LiveIndicator />
          </div>
          <div className="ml-auto flex items-center gap-1">
            {/* The guard's main job (recording entries and exits) is one tap away from every page. */}
            {user?.role === 'ADMIN' && !loc.pathname.startsWith('/parking-map') && (
              <Button asChild size="sm" className="mr-1">
                <Link to="/parking-map" aria-label="Gate: record vehicle entry or exit">
                  <DoorOpen /> Gate
                </Link>
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} aria-label="Toggle theme">
              {dark ? <Sun /> : <Moon />}
            </Button>
            <Button variant="ghost" size="icon" className="relative" onClick={() => nav('/notifications')} aria-label="Notifications">
              <Bell />
              {unread > 0 && (
                <span className="bg-occupied absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md py-1 pr-2 pl-1">
                  <span className="bg-primary/15 text-primary flex size-8 items-center justify-center rounded-full text-xs font-semibold">{initials}</span>
                  <span className="hidden text-left leading-tight md:block">
                    <span className="block text-sm font-medium">{user.full_name}</span>
                    <span className="text-muted-foreground block text-xs">{ROLE_LABEL[user.role]}</span>
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <p className="truncate">{user.full_name}</p>
                  <p className="text-muted-foreground truncate text-xs font-normal">{user.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => nav('/profile')}>
                  <UserIcon /> Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => nav('/account-settings')}>
                  <KeyRound /> Account Settings
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => nav('/notifications')}>
                  <Bell /> Notifications
                </DropdownMenuItem>
                {installApp.canInstall && (
                  <DropdownMenuItem onClick={installApp.install}>
                    <installApp.Icon /> Install app
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={async () => {
                    await logout()
                    nav('/login')
                  }}
                >
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="print-area mx-auto w-full max-w-7xl min-w-0 flex-1 px-[max(0.75rem,env(safe-area-inset-left))] pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-[max(1.5rem,env(safe-area-inset-left))] sm:pt-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {/* Inside the layout, so the menu and header stay put while a page loads. */}
          <Suspense
            fallback={
              <div className="flex justify-center py-24" role="status" aria-label="Loading page">
                <Loader2 className="text-primary size-7 animate-spin" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
        {installApp.dialog}
      </div>
    </div>
  )
}
