import { Link } from 'react-router-dom'
import { ArrowRight, CalendarClock, CalendarDays, CarFront, Clock, LogIn, LogOut, ShieldCheck, SquareCheckBig, Users } from 'lucide-react'
import { ChartCard, EntriesExitsChart, OccupancyBars } from '@/components/charts'
import { ParkingAreasCard } from '@/components/parking'
import { MetricCard, PageHeader, StatusBadge } from '@/components/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge, Skeleton } from '@/components/ui/misc'
import { useLiveRefresh } from '@/context/RealtimeContext'
import { useFetch } from '@/lib/hooks'
import type { AvailabilitySummary, ParkingArea, ParkingEvent, Paginated, Transaction } from '@/lib/types'
import { cn, fmtDate, fmtTime, shortDate, todayISO } from '@/lib/utils'

type Summary = AvailabilitySummary & {
  users: { students: number; faculty: number }
  today: { entries: number; exits: number }
  registered_vehicles: number
  upcoming_events: number
  pending_verifications: number
  over_capacity_zones: string[]
  areas: ParkingArea[]
}

export default function AdminDashboard() {
  const summary = useFetch<Summary>('/dashboard/summary/')
  const analytics = useFetch<{ daily: { date: string; entries: number; exits: number }[] }>('/analytics/')
  const recent = useFetch<Paginated<Transaction>>('/transactions/', { page_size: 8, ordering: '-id' })
  const nextEvent = useFetch<Paginated<ParkingEvent>>('/events/', { status: 'PUBLISHED', ordering: 'starts_at', page_size: 1 })

  useLiveRefresh(() => {
    summary.reload()
    recent.reload()
    analytics.reload()
    nextEvent.reload()
  })

  const s = summary.data
  return (
    <div className="space-y-6">
      <PageHeader
        title="Administrator Dashboard"
        description="Overview of campus parking, updated in real time."
        actions={
          <>
            {/* The gate work first: entry = tap a green space on the map; exit = search the plate. */}
            <Button asChild>
              <Link to="/parking-map">
                <LogIn /> Record entry
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/parking-map?focus=plate">
                <LogOut /> Record exit
              </Link>
            </Button>
          </>
        }
      />

      {!!s?.over_capacity_zones.length && (
        <div role="alert" className="border-occupied/40 bg-occupied/10 text-occupied rounded-lg border px-4 py-3 text-sm font-medium">
          Over capacity: {s.over_capacity_zones.join(', ')}. New parking is blocked and parked vehicles remain recorded.
        </div>
      )}
      {!!s?.pending_verifications && (
        <Link to="/user-management?tab=verification" className="border-reserved/50 bg-reserved/10 flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
          <ShieldCheck className="size-5 shrink-0" />
          <span><strong>{s.pending_verifications}</strong> registration(s) are waiting for School ID verification.</span>
          <ArrowRight className="ml-auto size-4 shrink-0" />
        </Link>
      )}


      {/*
        The nine dashboard statistics, grouped into four cards. Each card keeps one headline number and lists the
        related figures underneath. All values come from the same /dashboard/summary/ calculations as before.
      */}
      {!s ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Available spaces"
            value={s.overall.available}
            sub={`${s.overall.availability_pct}% of all spaces are free`}
            icon={SquareCheckBig}
            tone="available"
            details={[
              { label: 'Total spaces', value: s.overall.total, hint: `${s.car.total} car · ${s.motorcycle.total} motorcycle` },
              { label: 'Occupied', value: s.overall.occupied, hint: `${s.overall.occupancy_pct}% occupancy` },
            ]}
          />
          <MetricCard
            label="Currently parked"
            value={s.currently_parked}
            sub="Vehicles on campus right now"
            icon={CarFront}
            details={[
              { label: 'Entries today', value: s.today.entries },
              { label: 'Exits today', value: s.today.exits },
              { label: 'Registered vehicles', value: s.registered_vehicles },
            ]}
          />
          <MetricCard
            label="Registered users"
            value={s.users.students + s.users.faculty}
            sub="Approved student assistants and faculty"
            icon={Users}
            tone="muted"
            details={[
              { label: 'Student assistants', value: s.users.students, hint: `Student spaces: ${s.student.total} (${s.student.available} available)` },
              { label: 'Faculty members', value: s.users.faculty, hint: `Faculty spaces: ${s.faculty.total} (${s.faculty.available} available)` },
            ]}
          />
          <MetricCard
            label="Upcoming events"
            value={s.upcoming_events}
            sub="Published events"
            icon={CalendarDays}
            tone="event"
            details={[{ label: 'Event-reserved spaces', value: s.overall.event_reserved, hint: 'Held for events right now' }]}
            footer={
              <Link to="/event-parking" className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline">
                Manage event parking <ArrowRight className="size-3" />
              </Link>
            }
          />
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <RecentActivity data={recent.data} className="lg:col-span-2" />
        <NextEventCard event={nextEvent.data ? (nextEvent.data.results[0] ?? null) : undefined} />
      </div>

      <ParkingAreasCard areas={s?.areas} />

      <div className="grid gap-4 lg:grid-cols-5">
        <ChartCard title="Occupancy by parking area" description="Current status of every space" className="lg:col-span-2">
          {s ? (
            <OccupancyBars
              data={s.areas.map((a) => ({
                name: a.name,
                occupied: a.occupied_spaces,
                available: a.available_spaces,
                other: a.total_spaces - a.occupied_spaces - a.available_spaces,
              }))}
            />
          ) : (
            <Skeleton className="h-52" />
          )}
        </ChartCard>
        <ChartCard title="Daily entries and exits" description="Last 14 days" className="lg:col-span-3">
          {analytics.data ? <EntriesExitsChart data={analytics.data.daily} xKey="date" tickFormat={shortDate} /> : <Skeleton className="h-64" />}
        </ChartCard>
      </div>

    </div>
  )
}

function RecentActivity({ data, className }: { data?: Paginated<Transaction> | null; className?: string }) {
  return (
    <Card className={cn('gap-3', className)}>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="text-base">Latest vehicle activity</CardTitle>
        <Button asChild variant="ghost" size="sm">
          <Link to="/transactions">
            View all <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="px-0">
        <ul className="divide-y">
          {data?.results.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:flex-nowrap sm:px-5">
              <span className={`size-2 shrink-0 rounded-full ${t.status === 'ACTIVE' ? 'bg-occupied' : 'bg-available'}`} />
              <span className="font-mono font-semibold sm:w-24">{t.plate_number}</span>
              <span className="text-muted-foreground hidden min-w-0 flex-1 truncate sm:block">
                {t.owner} · {t.category_display}
              </span>
              <span className="font-medium sm:w-16">{t.slot_number}</span>
              <StatusBadge status={t.status === 'ACTIVE' ? 'ACTIVE' : t.status} />
              <span className="text-muted-foreground ml-auto text-right text-xs tabular-nums sm:w-24">{fmtTime(t.exit_time ?? t.entry_time)}</span>
            </li>
          ))}
          {data && !data.results.length && <li className="text-muted-foreground px-5 py-6 text-center text-sm">No transactions yet.</li>}
        </ul>
      </CardContent>
    </Card>
  )
}

const clock = (v: string) => new Date(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** The next published event (today's, if there is one), so the guard knows which spaces are held. */
function NextEventCard({ event }: { event: ParkingEvent | null | undefined }) {
  const today = event?.event_date === todayISO()
  const shown = 8
  return (
    <Card className="gap-3">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">{today ? 'Event today' : 'Next event'}</CardTitle>
        <CalendarDays className="text-event size-5" aria-hidden />
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {event === undefined ? (
          <Skeleton className="h-28" />
        ) : !event ? (
          <>
            <p className="text-muted-foreground">No upcoming events. Reserve spaces for an event so users are notified ahead of time.</p>
            <Button asChild variant="outline" size="sm">
              <Link to="/event-parking">
                <CalendarClock /> Event parking
              </Link>
            </Button>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <p className="font-semibold break-words">{event.name}</p>
              <p className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                {today ? <Badge className="bg-event text-white">Today</Badge> : <span className="flex items-center gap-1.5"><CalendarDays className="size-4" /> {fmtDate(event.event_date + 'T00:00')}</span>}
                <span className="flex items-center gap-1.5">
                  <Clock className="size-4" /> {clock(event.starts_at)} – {clock(event.ends_at)}
                </span>
              </p>
            </div>
            <div>
              <p className="text-muted-foreground mb-1.5 text-xs font-medium">
                {event.slot_numbers.length} space{event.slot_numbers.length === 1 ? '' : 's'} reserved
              </p>
              <div className="flex flex-wrap gap-1">
                {event.slot_numbers.slice(0, shown).map((n) => (
                  <span key={n} className="bg-event/15 text-event rounded px-1.5 py-0.5 text-xs font-semibold">{n}</span>
                ))}
                {event.slot_numbers.length > shown && <span className="text-muted-foreground px-1 py-0.5 text-xs">+{event.slot_numbers.length - shown} more</span>}
              </div>
            </div>
            <Link to="/event-parking" className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline">
              Manage event parking <ArrowRight className="size-3" />
            </Link>
          </>
        )}
      </CardContent>
    </Card>
  )
}
