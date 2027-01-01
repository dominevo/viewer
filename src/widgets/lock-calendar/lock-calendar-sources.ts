/**
 * What the preview of the lock-screen calendar knows of the person's own events (planning#1729), per source. The hub's
 * calendars and the iPhone's own answer apart, and one that did not answer never hides what the other gave.
 */
import type { AgendaEvent } from './lock-calendar-agenda.js'

/** `none`: no hub calendar is ticked (or may be read). `unreachable`: the hub did not answer. */
export type HubPreviewEvents =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'answered'; readonly events: readonly AgendaEvent[] }

/**
 * `none`: no calendar of the phone is ticked. `unsupported`: this binary was built before the app could read the phone's
 * events (an over-the-air update runs on it too). `unreachable`: the read failed. Without access to the phone's
 * calendars the read answers, with no event.
 */
export type PhonePreviewEvents =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'answered'; readonly events: readonly AgendaEvent[] }

export interface LockPreviewEvents {
  readonly hub: HubPreviewEvents
  readonly phone: PhonePreviewEvents
}

/** The events of the sources that answered, together; null when none did, which is not "no event". */
export function ownEvents(events: LockPreviewEvents): readonly AgendaEvent[] | null {
  const hub = events.hub.kind === 'answered' ? events.hub.events : null
  const phone = events.phone.kind === 'answered' ? events.phone.events : null
  if (hub === null && phone === null) return null
  return [...(hub ?? []), ...(phone ?? [])]
}
