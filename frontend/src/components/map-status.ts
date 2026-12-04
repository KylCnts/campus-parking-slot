import type { SpaceStatus } from '@/lib/types'

/** Colors and names of each space status, shared by the map, its list view and the slot dialogs. */
export const STATUS_META: Record<SpaceStatus, { label: string; fill: string; ink: string }> = {
  AVAILABLE: { label: 'Available', fill: 'var(--slot-available)', ink: '#ffffff' },
  OCCUPIED: { label: 'Occupied', fill: 'var(--slot-occupied)', ink: '#ffffff' },
  EVENT_RESERVED: { label: 'Reserved for Event', fill: 'var(--slot-event)', ink: '#ffffff' },
}
