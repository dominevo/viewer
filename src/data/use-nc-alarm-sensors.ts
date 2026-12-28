/**
 * The alarm screen's sensor table: the states of its openings and the switch that writes one membership.
 * Apart from `use-nc-alarm.ts`, which the alarm's own controls use wherever they are drawn.
 */
import { useEffect, useRef, useState } from 'react'
import { NC_ALARM_SENSORS_MAX } from '@dominevo/types/client'
import { keepPreviousData, useQuery, useQueryClient, type QueryCache, type UseQueryResult } from '@tanstack/react-query'
import {
  alarmSensorReadChunks,
  alarmSensorsHubTooOld,
  alarmSwitchOutcome,
  alarmSwitchPatch,
  beginAlarmSwitch,
  type AlarmSensorRow,
  type AlarmSwitchBegin,
  type AlarmSwitchWrite,
} from '../components/notifications/alarm-sensor-table-model.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import type { AlarmArmMode, NcAlarmSensors } from './nc-alarm.js'
import { ncNotConnectedError } from './nc-errors.js'
import { ALARM_CONFIG_KEY, useInvalidateAlarm } from './use-nc-alarm.js'
import { useAdminVerdict } from './use-me.js'
import { ncClientForTrpc } from './use-notification-center.js'

// The prefix every alarm key shares (`v2` = the app's query-key namespace, so a
// namespace-wide invalidation reaches it). The sensors key is a PREFIX: the
// asked ids follow it, and `useNcAlarmSensors` matches on the prefix alone.
export const ALARM_SENSORS_KEY = ['v2', 'nc', 'alarm-sensors'] as const

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// -- Sensor states (D697) -------------------------------------------

/** How often the states are re-read: fast while the panel is moving. */
export const ALARM_SENSORS_ACTIVE_MS = 5_000
export const ALARM_SENSORS_IDLE_MS = 15_000
/** A failed read is retried this many times (a by-name refusal never). */
export const ALARM_SENSORS_MAX_RETRIES = 2

/**
 * The poll interval of the sensors read. A hub that refused the read BY NAME
 * will not learn the method by being asked again - stop (the screen says so,
 * once).
 */
export function alarmSensorsRefetchMs(active: boolean, error: unknown): number | false {
  if (error !== null && error !== undefined && alarmSensorsHubTooOld(errorMessage(error))) return false
  return active ? ALARM_SENSORS_ACTIVE_MS : ALARM_SENSORS_IDLE_MS
}

export function alarmSensorsShouldRetry(failures: number, error: unknown): boolean {
  return !alarmSensorsHubTooOld(errorMessage(error)) && failures < ALARM_SENSORS_MAX_RETRIES
}

/**
 * How long a by-name refusal holds. The hub may be upgraded while the app
 * stays open, so the refusal expires; a reconnect (see `useNcAlarmSensors`)
 * ends it sooner.
 */
export const ALARM_SENSORS_REFUSAL_TTL_MS = 10 * 60_000

/** Is any sensors read carrying a FRESH by-name refusal at `now`? */
export function alarmSensorsRefused(cache: QueryCache, now: number = Date.now()): boolean {
  return cache
    .findAll({ queryKey: ALARM_SENSORS_KEY })
    .some(
      (q) =>
        q.state.error !== null &&
        now - q.state.errorUpdatedAt < ALARM_SENSORS_REFUSAL_TTL_MS &&
        alarmSensorsHubTooOld(errorMessage(q.state.error)),
    )
}

/** Drop the sensors reads that ended in an error (a reconnect may mean a new hub). */
export function forgetAlarmSensorsRefusals(cache: QueryCache): void {
  for (const q of cache.findAll({ queryKey: ALARM_SENSORS_KEY })) {
    if (q.state.error !== null) cache.remove(q)
  }
}

/**
 * Read the states in chunks of at most `NC_ALARM_SENSORS_MAX` ids, IN SEQUENCE
 * (one household is a handful of calls; parallel chunks would multiply the
 * hub's cross-process reads), and merge them. One failed chunk fails the read:
 * a half answer would show the other half as "not answered" (D315).
 */
export async function readAlarmSensorsChunked(
  ids: readonly number[],
  read: (chunk: readonly number[]) => Promise<NcAlarmSensors>,
): Promise<NcAlarmSensors> {
  const answers: NcAlarmSensors[] = []
  for (const chunk of alarmSensorReadChunks(ids, NC_ALARM_SENSORS_MAX)) answers.push(await read(chunk))
  return {
    sensors: answers.flatMap((a) => a.sensors),
    // The oldest chunk bounds how fresh the whole read is.
    readAt: answers.length === 0 ? 0 : Math.min(...answers.map((a) => a.readAt)),
  }
}

/** The states of the asked openings - only while the alarm screen is FOCUSED. */
export function useNcAlarmSensors(
  ids: readonly number[],
  active: boolean,
  focused: boolean,
): UseQueryResult<NcAlarmSensors> {
  const { controller, state } = useConnection()
  const verdict = useAdminVerdict()
  const queryClient = useQueryClient()
  // A hub that refused the read BY NAME will not learn it by being asked again,
  // and an errored query has no data, so it is always stale: a refocus would
  // re-ask it. Stop asking while any sensors read carries that refusal - but
  // only for a TTL, and not across a reconnect: the hub may have been upgraded.
  // This scan runs each render and relies on the query observer re-rendering
  // the component when the read errors (the cache itself is not subscribed to
  // here); the TTL is likewise only noticed on the next render (a refocus or
  // the next state change), which is when a new read would start anyway.
  const hubTooOld = alarmSensorsRefused(queryClient.getQueryCache())
  const [, setForgotten] = useState(0)
  const wasConnected = useRef(state === 'connected')
  useEffect(() => {
    const connected = state === 'connected'
    if (connected && !wasConnected.current) {
      forgetAlarmSensorsRefusals(queryClient.getQueryCache())
      // Removing a query does not re-render a disabled observer: do it here so
      // the gate is re-evaluated against the emptied cache.
      setForgotten((n) => n + 1)
    }
    wasConnected.current = connected
  }, [state, queryClient])
  return useQuery<NcAlarmSensors>({
    queryKey: [...ALARM_SENSORS_KEY, ids],
    enabled: state === 'connected' && verdict === 'admin' && focused && ids.length > 0 && !hubTooOld,
    // A change of the candidate set must not flash every row back to "Checking...".
    placeholderData: keepPreviousData,
    refetchInterval: (query) => alarmSensorsRefetchMs(active, query.state.error),
    retry: alarmSensorsShouldRetry,
    queryFn: () =>
      readAlarmSensorsChunked(ids, (chunk) => {
        const system = controller.getSystem()
        if (!system) return Promise.reject(ncNotConnectedError())
        return ncClientForTrpc(system.trpcClient).getAlarmSensors(chunk)
      }),
  })
}

// -- The switch (D697) ----------------------------------------------

export type NcAlarmSwitchNotice =
  | { readonly kind: 'refused'; readonly inFlight: AlarmSwitchWrite }
  | { readonly kind: 'not-landed'; readonly write: AlarmSwitchWrite }
  | { readonly kind: 'failed'; readonly write: AlarmSwitchWrite; readonly error: Error }

export interface NcAlarmSwitch {
  readonly inFlight: AlarmSwitchWrite | null
  readonly notice: NcAlarmSwitchNotice | null
  readonly press: (
    mode: AlarmArmMode,
    row: AlarmSensorRow,
    kind: 'blocks' | 'secureOnArm',
    nextValue: boolean,
  ) => void
}

/** Pure: what a press does given the in-flight write - tested without React. */
export function alarmSwitchPress(
  inFlight: AlarmSwitchWrite | null,
  mode: AlarmArmMode,
  row: AlarmSensorRow,
  kind: 'blocks' | 'secureOnArm',
  nextValue: boolean,
): AlarmSwitchBegin {
  return beginAlarmSwitch(inFlight, mode, row, kind, nextValue)
}

/**
 * One membership write at a time. The gate is a REF (two presses in one tick
 * cannot both start), mirrored into state for rendering. The hub's answer is
 * what the screen then shows: `landed` replaces the cached config, anything
 * else is said and the alarm queries are re-read. No optimistic flip.
 */
export function useNcAlarmSwitch(): NcAlarmSwitch {
  const { controller } = useConnection()
  const queryClient = useQueryClient()
  const invalidate = useInvalidateAlarm()
  const gate = useRef<AlarmSwitchWrite | null>(null)
  const [inFlight, setInFlight] = useState<AlarmSwitchWrite | null>(null)
  const [notice, setNotice] = useState<NcAlarmSwitchNotice | null>(null)

  const run = async (write: AlarmSwitchWrite): Promise<void> => {
    try {
      const system = controller.getSystem()
      if (!system) throw ncNotConnectedError()
      const answer = await ncClientForTrpc(system.trpcClient).setAlarmConfig(alarmSwitchPatch(write))
      if (alarmSwitchOutcome(write, answer.settings).kind === 'landed') {
        queryClient.setQueryData(ALARM_CONFIG_KEY, answer)
      } else {
        setNotice({ kind: 'not-landed', write })
        void invalidate()
      }
    } catch (error) {
      setNotice({ kind: 'failed', write, error: error instanceof Error ? error : new Error(String(error)) })
      void invalidate()
    } finally {
      gate.current = null
      setInFlight(null)
      // "Wait for it to finish" is stale the moment it has finished.
      setNotice((current) => (current?.kind === 'refused' ? null : current))
    }
  }

  const press = (
    mode: AlarmArmMode,
    row: AlarmSensorRow,
    kind: 'blocks' | 'secureOnArm',
    nextValue: boolean,
  ): void => {
    const begin = alarmSwitchPress(gate.current, mode, row, kind, nextValue)
    if (begin.kind === 'refused') {
      setNotice({ kind: 'refused', inFlight: begin.inFlight })
      return
    }
    gate.current = begin.write
    setInFlight(begin.write)
    setNotice(null)
    void run(begin.write)
  }

  return { inFlight, notice, press }
}
