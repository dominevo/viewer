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
import { log } from '../../lib/logger.js'
import { EVERYTHING, parseSelection, serializeSelection, type LockCalendarSelection } from './lock-calendar-model.js'

/** One calendar of either source, as the picker lists it. `source` is a word to translate, never shown raw. */
export interface ListedCalendar {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly source: 'ha' | 'imported' | 'addon' | 'phone'
}

const CALENDARS_STALE_MS = 30_000

/** The hub's calendars that are on. An unanswered hub is an error (the picker says so), never an empty list. */
export function useHubCalendars(): UseQueryResult<readonly ListedCalendar[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly ListedCalendar[]>({
    queryKey: ['v2', 'lock-calendar', 'hub-calendars'],
    enabled: state === 'connected',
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
  const [state, setState] = useState<{ ready: boolean; selection: LockCalendarSelection }>({ ready: false, selection: EVERYTHING })

  const [writeFailed, setWriteFailed] = useState(false)
  /** The last choice the native side confirmed: what a failed write returns to. */
  const stored = useRef<LockCalendarSelection>(EVERYTHING)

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
        if (!cancelled) setState({ ready: true, selection: EVERYTHING })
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
