import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import AppLayout from '@/components/AppLayout'
import { useAuth } from '@/context/AuthContext'
import { RealtimeProvider } from '@/context/RealtimeContext'
import type { Role } from '@/lib/types'

// Login is part of the first download. Every other page loads when it is first opened, so phones download far less.
import Login from '@/pages/auth/Login'

const ForgotPassword = lazy(() => import('@/pages/auth/ForgotPassword'))
const Register = lazy(() => import('@/pages/auth/Register'))
const ResetPassword = lazy(() => import('@/pages/auth/ResetPassword'))
const Privacy = lazy(() => import('@/pages/legal/Privacy'))

const AdminDashboard = lazy(() => import('@/pages/admin/AdminDashboard'))
const EmailHistory = lazy(() => import('@/pages/admin/EmailHistory'))
const EventParking = lazy(() => import('@/pages/admin/EventParking'))
const Analytics = lazy(() => import('@/pages/admin/Analytics'))
const LogsAudit = lazy(() => import('@/pages/admin/LogsAudit'))
const ParkingSpaces = lazy(() => import('@/pages/admin/ParkingSpaces'))
const Reports = lazy(() => import('@/pages/admin/Reports'))
const SettingsPage = lazy(() => import('@/pages/admin/Settings'))
const UserManagement = lazy(() => import('@/pages/admin/UserManagement'))

const Guidelines = lazy(() => import('@/pages/user/Guidelines'))
const MyParking = lazy(() => import('@/pages/user/MyParking'))
const MyVehicle = lazy(() => import('@/pages/user/MyVehicle'))
const UserDashboard = lazy(() => import('@/pages/user/UserDashboard'))

const AccountSettings = lazy(() => import('@/pages/common/AccountSettings'))
const NotFound = lazy(() => import('@/pages/common/NotFound'))
const Notifications = lazy(() => import('@/pages/common/Notifications'))
const ParkingMap = lazy(() => import('@/pages/common/ParkingMap'))
const Profile = lazy(() => import('@/pages/common/Profile'))
const Transactions = lazy(() => import('@/pages/common/Transactions'))

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Loader2 className="text-primary size-8 animate-spin" />
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace />
  if (user.must_change_password && location.pathname !== '/account-settings') return <Navigate to="/account-settings" replace />
  return <RealtimeProvider>{children}</RealtimeProvider>
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth()
  if (!user || !roles.includes(user.role)) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  if (user) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

/**
 * Old addresses of pages that were combined. They keep working (bookmarks and links in older notifications),
 * and any query such as ?plate= is carried over.
 */
function MovedTo({ to, set }: { to: string; set?: Record<string, string> }) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  Object.entries(set ?? {}).forEach(([k, v]) => params.set(k, v))
  const search = params.toString()
  return <Navigate to={{ pathname: to, search: search ? `?${search}` : '' }} replace />
}

function Dashboard() {
  const { user } = useAuth()
  if (user?.role === 'ADMIN') return <AdminDashboard />
  return <UserDashboard />
}

const ADMIN: Role[] = ['ADMIN']
const MEMBERS: Role[] = ['STUDENT', 'FACULTY']

export default function App() {
  const only = (roles: Role[], el: ReactNode) => <RequireRole roles={roles}>{el}</RequireRole>
  return (
    <BrowserRouter>
      <Suspense fallback={<FullScreenLoader />}>
        <Routes>
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
          <Route path="/register" element={<Navigate to="/register/student" replace />} />
          <Route path="/register/:type" element={<PublicOnly><Register /></PublicOnly>} />
          <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/privacy" element={<Privacy />} />
  
          <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            {/* Live map + vehicle entry + vehicle exit + parked vehicles (admin); read-only map for members. */}
            <Route path="/parking-map" element={<ParkingMap />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/account-settings" element={<AccountSettings />} />
            <Route path="/notifications" element={<Notifications />} />
  
            <Route path="/analytics" element={only(ADMIN, <Analytics />)} />
            <Route path="/parking-spaces" element={only(ADMIN, <ParkingSpaces />)} />
            <Route path="/event-parking" element={only(ADMIN, <EventParking />)} />
            <Route path="/email-history" element={only(ADMIN, <EmailHistory />)} />
            <Route path="/user-management" element={only(ADMIN, <UserManagement />)} />
            <Route path="/logs" element={only(ADMIN, <LogsAudit />)} />
            <Route path="/reports" element={only(ADMIN, <Reports />)} />
            <Route path="/settings" element={only(ADMIN, <SettingsPage />)} />
            <Route path="/transactions" element={only(ADMIN, <Transactions />)} />
  
            <Route path="/my-parking" element={only(MEMBERS, <MyParking />)} />
            <Route path="/my-vehicle" element={only(MEMBERS, <MyVehicle />)} />
            <Route path="/guidelines" element={<Guidelines />} />
  
            {/* Addresses of pages that were combined into the pages above. */}
            <Route path="/availability" element={<MovedTo to="/parking-map" />} />
            <Route path="/entry" element={<MovedTo to="/parking-map" />} />
            <Route path="/exit" element={<MovedTo to="/parking-map" />} />
            <Route path="/parked" element={<MovedTo to="/parking-map" set={{ view: 'parked' }} />} />
            <Route path="/verifications" element={<MovedTo to="/user-management" set={{ tab: 'verification' }} />} />
            <Route path="/users" element={<MovedTo to="/user-management" set={{ tab: 'users' }} />} />
            <Route path="/vehicles" element={<MovedTo to="/user-management" set={{ tab: 'vehicles' }} />} />
            <Route path="/audit-trail" element={<MovedTo to="/logs" />} />
            <Route path="/activity-logs" element={<MovedTo to="/logs" set={{ tab: 'activity' }} />} />
            {/*
              User Reports and Record Reports were removed (concerns go to the guard at the parking area; wrong records
              are corrected in Transactions). Old notifications and bookmarks still link here, so they open the dashboard.
            */}
            <Route path="/my-reports" element={<Navigate to="/dashboard" replace />} />
            <Route path="/user-reports" element={<Navigate to="/dashboard" replace />} />
            <Route path="/incident-reports" element={<Navigate to="/dashboard" replace />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
