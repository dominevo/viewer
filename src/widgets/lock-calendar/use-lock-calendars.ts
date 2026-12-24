/**
 * The data behind Settings -> Widgets -> Lock screen and Watch -> Calendar (planning#1408): the hub's calendars (a
 * `calendarsRead` call), the iPhone's (EventKit, through the native kit) and the stored choice. The choice is written
 * through the push kit's native bridge, which stores it in the app group, reloads the lock-screen widget and queues it
 * for the watch.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useConnection } from '../../connection/ConnectionProvider.js'
import { capQuery } from '../../data/cap-query.js'
import { useHasFeature, useMe } from '../../data/use-me.js'
import { log } from '../../lib/logger.js'
import { NOTHING, parseSelection, serializeSelection, type LockCalendarSelection } from './lock-calendar-model.js'

/** One calendar of either source, as the picker lists it. `source` is a word to translate, never shown raw. */
export interface ListedCalendar {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly source: 'ha' | 'imported' | 'addon' | 'phone'
}

const CALENDARS_STALE_MS = 30_000

/** Listed in `PER_SESSION_QUERY_PREFIXES`: the answer belongs to one person, and the next sign-in resets it. */
export const HUB_CALENDARS_QUERY_KEY: readonly string[] = ['v2', 'lock-calendar', 'hub-calendars']

/**
 * Whether this session may read the hub's calendars (`calendars.view`): `pending` while `auth.me` has not answered,
 * `unknown` when it failed, `denied` only on an answer without the feature.
 */
export type HubCalendarAccess = 'pending' | 'granted' | 'denied' | 'unknown'

/** The slice of the `auth.me` query the access is read from. */
export interface HubCalendarAccessSource {
  readonly isError: boolean
  readonly answered: boolean
}

export function hubCalendarAccessFrom(me: HubCalendarAccessSource, holdsFeature: boolean): HubCalendarAccess {
  if (holdsFeature) return 'granted'
  if (me.answered) return 'denied'
  return me.isError ? 'unknown' : 'pending'
}

/** The hub's calendars as the picker reads them. `data` is set only under `granted`: a list cached for another person is never handed out. */
export interface HubCalendars {
  readonly access: HubCalendarAccess
  readonly data: readonly ListedCalendar[] | undefined
  readonly isError: boolean
  readonly isPending: boolean
}

/**
 * The hub's calendars that are on, read only by a session that holds `calendars.view` (the hub refuses anyone else, and
 * a refusal would read as an unreachable hub). An unanswered hub is an error (the picker says so), never an empty list.
 */
export function useHubCalendars(): HubCalendars {
  const { controller, state } = useConnection()
  const me = useMe()
  const access = hubCalendarAccessFrom({ isError: me.isError, answered: me.data !== undefined }, useHasFeature('calendars.view'))
  const granted = access === 'granted'
  const query = useQuery<readonly ListedCalendar[]>({
    queryKey: HUB_CALENDARS_QUERY_KEY,
    enabled: state === 'connected' && granted,
    staleTime: CALENDARS_STALE_MS,
    retry: false,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const answer = await capQuery(system.trpcClient as unknown as Record<string, unknown>, 'calendarsRead', 'listCalendars', undefined, {
        rethrow: true,
      })
      // The hub has no calendars feature: a real answer, nothing to pick.
      if (answer === null) return []
      return answer
        .filter((calendar) => calendar.enabled && calendar.visible)
        .map((calendar) => ({ id: calendar.id, name: calendar.name, color: calendar.color, source: calendar.source }))
    },
  })
  if (!granted) return { access, data: undefined, isError: access === 'unknown', isPending: access === 'pending' }
  return { access, data: query.data, isError: query.isError, isPending: query.isPending }
}

/** The iPhone's calendars; empty without access (the section then explains nothing: there is nothing to pick). */
export function usePhoneCalendars(): UseQueryResult<readonly ListedCalendar[]> {
  return useQuery<readonly ListedCalendar[]>({
    queryKey: ['v2', 'lock-calendar', 'phone-calendars'],
    staleTime: CALENDARS_STALE_MS,
    queryFn: async () => {
      const kit = await import('dominevo-push-kit')
      return (await kit.listPhoneCalendars()).map((calendar) => ({ ...calendar, source: 'phone' as const }))
    },
  })
}

export interface LockCalendarChoice {
  /** False until the stored choice is read: the page draws nothing a read could contradict. */
  readonly ready: boolean
  readonly selection: LockCalendarSelection
  /** The last write failed and the pick was rolled back; cleared by the next update. */
  readonly writeFailed: boolean
  readonly update: (next: LockCalendarSelection) => void
}

export function useLockCalendarChoice(): LockCalendarChoice {
  const [state, setState] = useState<{ ready: boolean; selection: LockCalendarSelection }>({ ready: false, selection: NOTHING })

  const [writeFailed, setWriteFailed] = useState(false)
  /** The last choice the native side confirmed: what a failed write returns to. */
  const stored = useRef<LockCalendarSelection>(NOTHING)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const kit = await import('dominevo-push-kit')
        const selection = parseSelection(await kit.readLockCalendarSelection())
        if (!cancelled) {
          stored.current = selection
          setState({ ready: true, selection })
        }
      } catch (error) {
        log.warn('widgets', 'lock calendar choice read failed', { error: error instanceof Error ? error.message : String(error) })
        if (!cancelled) setState({ ready: true, selection: NOTHING })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // The pick shows at once, but it is only kept once the native write answered: a failed write puts the stored value back.
  const update = useCallback((next: LockCalendarSelection): void => {
    setWriteFailed(false)
    setState({ ready: true, selection: next })
    void (async () => {
      try {
        await (await import('dominevo-push-kit')).writeLockCalendarSelection(serializeSelection(next))
        stored.current = next
      } catch (error) {
        log.warn('widgets', 'lock calendar choice write failed', { error: error instanceof Error ? error.message : String(error) })
        setState({ ready: true, selection: stored.current })
        setWriteFailed(true)
      }
    })()
  }, [])

  return { ready: state.ready, selection: state.selection, writeFailed, update }
}
