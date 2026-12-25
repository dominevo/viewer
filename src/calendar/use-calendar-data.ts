/**
 * use-calendar-data — the hub reads and writes of the Calendar app: the calendars (`calendars-read`), the
 * events of a window, and create / update / delete through `calendars-edit`.
 *
 * A read that fails is an error the screen says, never an empty calendar (D315). A hub with no calendars
 * feature answers `null`: a real answer of "nothing here", like the lock-screen picker's.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo } from 'react'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutateOrThrow, capQuery } from '../data/cap-query.js'
import { rereadWhenUnknown } from '../data/reread-when-unknown.js'
import { useHasFeature, useMe } from '../data/use-me.js'
import { answerOf, type AnswerState } from './calendar-answers.js'
import { isHidden, type CalendarPrefs } from './calendar-prefs.js'
import { useCalendarPrefsStore } from './calendar-prefs-store.js'
import type { CalendarEntry, CalendarEvent, CalendarEventDraft, CalendarWriteResult } from './calendar-types.js'

const CALENDARS_STALE_MS = 30_000
const EVENTS_STALE_MS = 15_000
const QUERY_ROOT = ['v2', 'calendar'] as const

function useTrpcClient(): () => Record<string, unknown> {
  const { controller } = useConnection()
  return useCallback(() => {
    const system = controller.getSystem()
    if (!system) throw new Error('not connected')
    return system.trpcClient as unknown as Record<string, unknown>
  }, [controller])
}

/** Every calendar the hub lists that is switched on, hub-hidden ones left out. */
export function useCalendars(): UseQueryResult<readonly CalendarEntry[]> {
  const { state } = useConnection()
  const client = useTrpcClient()
  return useQuery<readonly CalendarEntry[]>({
    queryKey: [...QUERY_ROOT, 'calendars'],
    enabled: state === 'connected',
    staleTime: CALENDARS_STALE_MS,
    retry: false,
    queryFn: async () => {
      const answer = await capQuery(client(), 'calendarsRead', 'listCalendars', undefined, { rethrow: true })
      return (answer ?? []).filter((calendar) => calendar.enabled && calendar.visible)
    },
  })
}

/** The events of `[startMs, endMs)` of every calendar; the previous window stays up while the next loads. */
export function useCalendarEvents(window: { readonly startMs: number; readonly endMs: number }): UseQueryResult<readonly CalendarEvent[]> {
  const { state } = useConnection()
  const client = useTrpcClient()
  return useQuery<readonly CalendarEvent[]>({
    queryKey: [...QUERY_ROOT, 'events', window.startMs, window.endMs],
    enabled: state === 'connected',
    staleTime: EVENTS_STALE_MS,
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async () => (await capQuery(client(), 'calendarsRead', 'listEvents', { startMs: window.startMs, endMs: window.endMs }, { rethrow: true })) ?? [],
  })
}

/** The device prefs, loaded once. */
export function useCalendarPrefs(): CalendarPrefs {
  const prefs = useCalendarPrefsStore((s) => s.prefs)
  const hydrate = useCalendarPrefsStore((s) => s.hydrate)
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  return prefs
}

/** The events of calendars the person has not hidden on this device. */
export function useShownEvents(events: readonly CalendarEvent[] | undefined, prefs: CalendarPrefs): readonly CalendarEvent[] {
  return useMemo(() => (events ?? []).filter((event) => !isHidden(prefs, event.calendarId)), [events, prefs])
}

/** Whether this session may create, change and delete events (`calendars.edit`). */
export function useCanEditCalendars(): boolean {
  return useHasFeature('calendars.edit')
}

/** Whether the hub has answered who this session is: until it has, "may not edit" is not yet a fact. */
export function useSessionAnswer(): AnswerState {
  const me = useMe()
  return answerOf({ hasData: me.data !== undefined, isError: me.isError, paused: me.fetchStatus === 'paused' })
}

export interface EventWriters {
  readonly create: UseMutationResult<CalendarWriteResult, Error, { readonly calendarId: string; readonly event: CalendarEventDraft }>
  readonly update: UseMutationResult<CalendarWriteResult, Error, { readonly calendarId: string; readonly eventId: string; readonly event: CalendarEventDraft }>
  readonly remove: UseMutationResult<CalendarWriteResult, Error, { readonly calendarId: string; readonly eventId: string }>
}

/** The three writes. A typed refusal comes back as the answer; a transport failure throws. The events window is refetched after an accepted write, and after one whose outcome is not known. */
export function useEventWriters(): EventWriters {
  const client = useTrpcClient()
  const queryClient = useQueryClient()
  const refresh = useCallback(
    (result: CalendarWriteResult) => {
      if (result.ok) void queryClient.invalidateQueries({ queryKey: [...QUERY_ROOT, 'events'] })
    },
    [queryClient],
  )
  const reread = rereadWhenUnknown(queryClient, [...QUERY_ROOT, 'events'])
  const create = useMutation({
    mutationFn: (input: { readonly calendarId: string; readonly event: CalendarEventDraft }) => capMutateOrThrow(client(), 'calendarsEdit', 'createEvent', input),
    onSuccess: refresh,
    onError: reread,
  })
  const update = useMutation({
    mutationFn: (input: { readonly calendarId: string; readonly eventId: string; readonly event: CalendarEventDraft }) => capMutateOrThrow(client(), 'calendarsEdit', 'updateEvent', input),
    onSuccess: refresh,
    onError: reread,
  })
  const remove = useMutation({
    mutationFn: (input: { readonly calendarId: string; readonly eventId: string }) => capMutateOrThrow(client(), 'calendarsEdit', 'deleteEvent', input),
    onSuccess: refresh,
    onError: reread,
  })
  return { create, update, remove }
}
