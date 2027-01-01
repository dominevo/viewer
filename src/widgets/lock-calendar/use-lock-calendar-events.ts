/**
 * The person's own events for the preview of the lock-screen calendar (planning#1729): the next days of the hub's
 * calendars, read once and narrowed here to the calendars ticked, so that a tick redraws the preview without another
 * read. Only a session that may read the hub's calendars asks, and only once a hub calendar is ticked. The phone's own
 * calendars are not read: the app has no way to list their events.
 */
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useConnection } from '../../connection/ConnectionProvider.js'
import { capQuery, isCapClient } from '../../data/cap-query.js'
import { AGENDA_DAYS, dayStart, type AgendaEvent } from './lock-calendar-agenda.js'
import { HUB_CALENDARS_QUERY_KEY, type HubCalendarAccess } from './use-lock-calendars.js'

const EVENTS_STALE_MS = 60_000

/** Under the hub calendars' key: the answer belongs to one person, and the next sign-in resets it with them. */
export const HUB_EVENTS_QUERY_KEY: readonly string[] = [...HUB_CALENDARS_QUERY_KEY, 'events']

/**
 * What the preview can draw of the person's own: `none` when no hub calendar is ticked (or may be read), `loading`
 * until the hub answers, `unreachable` when it did not, else the events of the ticked calendars (possibly none).
 */
export type LockPreviewEvents =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'answered'; readonly events: readonly AgendaEvent[] }

const NONE: LockPreviewEvents = { kind: 'none' }
const LOADING: LockPreviewEvents = { kind: 'loading' }
const UNREACHABLE: LockPreviewEvents = { kind: 'unreachable' }

export function useLockCalendarEvents(hubIds: readonly string[], access: HubCalendarAccess, nowMs: number): LockPreviewEvents {
  const { controller, state } = useConnection()
  const wanted = access === 'granted' && hubIds.length > 0
  const startMs = dayStart(nowMs)
  const endMs = dayStart(nowMs, AGENDA_DAYS)
  const query = useQuery<readonly AgendaEvent[]>({
    queryKey: [...HUB_EVENTS_QUERY_KEY, startMs, endMs],
    enabled: state === 'connected' && wanted,
    staleTime: EVENTS_STALE_MS,
    retry: false,
    queryFn: async () => {
      const client: unknown = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      const answer = await capQuery(client, 'calendarsRead', 'listEvents', { startMs, endMs }, { rethrow: true })
      return answer ?? []
    },
  })
  const { data, isError } = query
  return useMemo(() => {
    if (!wanted) return NONE
    if (data !== undefined) return { kind: 'answered', events: data.filter((event) => hubIds.includes(event.calendarId)) }
    if (isError || state === 'disconnected') return UNREACHABLE
    return LOADING
  }, [wanted, data, isError, state, hubIds])
}
