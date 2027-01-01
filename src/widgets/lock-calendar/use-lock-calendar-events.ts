/**
 * The person's own events for the preview of the lock-screen calendar (planning#1729), from both sources the widget
 * reads. The hub's: the next days of its calendars, read once and narrowed here to the calendars ticked, so that a tick
 * redraws the preview without another read; only a session that may read the hub's calendars asks, and only once a hub
 * calendar is ticked. The iPhone's own: the events of the ticked calendars of the phone, read by the native kit, which
 * never asks for access. Those stay on the phone: they are drawn, never sent anywhere and never logged, and they are
 * dropped with the page. The two answer apart (`LockPreviewEvents`).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useConnection } from '../../connection/ConnectionProvider.js'
import { capQuery, isCapClient } from '../../data/cap-query.js'
import { log } from '../../lib/logger.js'
import { AGENDA_DAYS, dayStart, localDates, type AgendaEvent } from './lock-calendar-agenda.js'
import type { HubPreviewEvents, LockPreviewEvents, PhonePreviewEvents } from './lock-calendar-sources.js'
import { HUB_CALENDARS_QUERY_KEY, type HubCalendarAccess } from './use-lock-calendars.js'

const EVENTS_STALE_MS = 60_000

/** Under the hub calendars' key: the answer belongs to one person, and the next sign-in resets it with them. */
export const HUB_EVENTS_QUERY_KEY: readonly string[] = [...HUB_CALENDARS_QUERY_KEY, 'events']
export const PHONE_EVENTS_QUERY_KEY: readonly string[] = ['v2', 'lock-calendar', 'phone-events']

/** The calendars ticked, per source. */
export interface PickedCalendars {
  readonly hubIds: readonly string[]
  readonly phoneIds: readonly string[]
}

const NONE = { kind: 'none' } as const
const LOADING = { kind: 'loading' } as const
const UNREACHABLE = { kind: 'unreachable' } as const
const UNSUPPORTED = { kind: 'unsupported' } as const

/** The phone's events of `ids`; null on a binary built before the kit could read them. */
async function readPhoneEvents(startMs: number, endMs: number, ids: readonly string[]): Promise<readonly AgendaEvent[] | null> {
  try {
    const events = await (await import('dominevo-push-kit')).listPhoneCalendarEvents(startMs, endMs, ids)
    return events === null ? null : events.map((event) => ({ ...event, source: 'phone' as const }))
  } catch (error) {
    // The failure's own words only: nothing of an event is ever logged.
    log.warn('widgets', 'lock calendar phone events read failed', { error: error instanceof Error ? error.message : String(error) })
    throw error
  }
}

export function useLockCalendarEvents(picked: PickedCalendars, access: HubCalendarAccess, nowMs: number): LockPreviewEvents {
  const { controller, state } = useConnection()
  const { hubIds, phoneIds } = picked
  const hubWanted = access === 'granted' && hubIds.length > 0
  const phoneWanted = phoneIds.length > 0
  const startMs = dayStart(nowMs)
  const endMs = dayStart(nowMs, AGENDA_DAYS)
  const hubQuery = useQuery<readonly AgendaEvent[]>({
    queryKey: [...HUB_EVENTS_QUERY_KEY, startMs, endMs],
    enabled: state === 'connected' && hubWanted,
    staleTime: EVENTS_STALE_MS,
    retry: false,
    queryFn: async () => {
      const client: unknown = controller.getSystem()?.trpcClient
      if (!isCapClient(client)) throw new Error('not connected')
      const answer = await capQuery(client, 'calendarsRead', 'listEvents', { startMs, endMs }, { rethrow: true })
      return (answer ?? []).map(localDates)
    },
  })
  // Only the ticked calendars are read, so a tick is another read: the last answer stays drawn meanwhile, narrowed to
  // the ticks. Nothing is kept once the page is gone.
  const phoneKey = useMemo(() => [...phoneIds].sort(), [phoneIds])
  const phoneQuery = useQuery<readonly AgendaEvent[] | null>({
    queryKey: [...PHONE_EVENTS_QUERY_KEY, startMs, endMs, phoneKey],
    enabled: phoneWanted,
    staleTime: EVENTS_STALE_MS,
    gcTime: 0,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: () => readPhoneEvents(startMs, endMs, phoneKey),
  })

  const { data: hubData, isError: hubFailed } = hubQuery
  const hub = useMemo<HubPreviewEvents>(() => {
    if (!hubWanted) return NONE
    if (hubData !== undefined) return { kind: 'answered', events: hubData.filter((event) => hubIds.includes(event.calendarId)) }
    if (hubFailed || state === 'disconnected') return UNREACHABLE
    return LOADING
  }, [hubWanted, hubData, hubFailed, state, hubIds])

  const { data: phoneData, isError: phoneFailed } = phoneQuery
  const phone = useMemo<PhonePreviewEvents>(() => {
    if (!phoneWanted) return NONE
    if (phoneFailed) return UNREACHABLE
    if (phoneData === null) return UNSUPPORTED
    if (phoneData !== undefined) return { kind: 'answered', events: phoneData.filter((event) => phoneIds.includes(event.calendarId)) }
    return LOADING
  }, [phoneWanted, phoneData, phoneFailed, phoneIds])

  return useMemo(() => ({ hub, phone }), [hub, phone])
}
