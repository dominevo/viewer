/** The totals of a past day of an energy system, from its recorded counters (planning#1422). */
import { useQuery } from '@tanstack/react-query'

import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { counterDayTotal } from './energy-figures.js'
import { DAY_PARTS, dayReading, type DayCounter, type DayPower, type DayResult, type DayResults } from './energy-day.js'
import type { Series } from './history/charts/series.js'
import type { TimeWindow } from './history/charts/chart-window.js'
import { DEVICE_PAST_ROOT } from './history/past-keys.js'
import { useClientOrThrow } from './history/use-past.js'
import type { EnergyReading, LinkedPump } from './kind-schemas.js'

const ENERGY_PREFIX = 'cap:energy-system.'
const PUMP_PREFIX = 'cap:heat-pump-status.energy.'
const STALE_MS = 10 * 60_000
const MAX_POINTS = 800

/** What the system records under this field; `undefined` = nothing. */
export const recordedAs = (series: readonly Series[], field: string): Series | undefined => series.find(({ key, scope }) => key === `${ENERGY_PREFIX}${field}` && scope === '')

/** When the system was first recorded; `null` = the hub does not say. */
export function recordedSince(series: readonly Series[]): number | null {
  const starts = series.flatMap(({ key, since }) => (since !== null && key.startsWith(ENERGY_PREFIX) ? [since] : []))
  return starts.length === 0 ? null : Math.min(...starts)
}

export interface PastDay {
  /** `null` = nothing was recorded. */
  readonly reading: EnergyReading | null
  /** The linked heat pump on that day. */
  readonly pump: LinkedPump | null
}
export type EnergyDayRead = { readonly status: 'pending' } | { readonly status: 'error'; readonly retry: () => void } | { readonly status: 'ok'; readonly day: PastDay }

export interface EnergyDayInput {
  readonly deviceId: number
  /** The device its heat pump is linked to. */
  readonly pumpId: number | null
  readonly series: readonly Series[]
  /** What the system says now: it tells a counter that rested from one that died. */
  readonly status: unknown
  /** `null` = no past day is asked for. */
  readonly window: TimeWindow | null
}

export interface Recorded {
  readonly results: DayResults
  readonly pump: Pick<LinkedPump, 'thermalKwh' | 'electricalKwh'> | null
}

type Field = DayCounter | DayPower
/** What a past day is read from, of all that can be: only what this system records. */
export const dayFields = (series: readonly Series[]): readonly Field[] =>
  DAY_PARTS.flatMap(({ power, counters }): readonly Field[] => [power, ...counters]).filter((field) => recordedAs(series, field) !== undefined)
export const energyDayKey = (deviceId: number, pumpId: number | null, from: number, fields: readonly Field[]): readonly unknown[] => [...DEVICE_PAST_ROOT, 'energy-day', deviceId, pumpId, from, fields]

export function useEnergyDay({ deviceId, pumpId, series, status, window }: EnergyDayInput): EnergyDayRead {
  const client = useClientOrThrow()
  const { state } = useConnection()
  const { from, to } = window ?? { from: 0, to: 0 }
  const fields = dayFields(series)
  const { data, isError, refetch, isFetching } = useQuery({
    queryKey: energyDayKey(deviceId, pumpId, from, fields),
    enabled: window !== null && state === 'connected',
    staleTime: STALE_MS,
    queryFn: async (): Promise<Recorded> => {
      const read = async (id: number, key: string): Promise<DayResult> => {
        const result = await capQuery(client(), 'deviceHistory', 'query', { deviceId: id, key, scope: '', from, to, resolution: 'auto', maxPoints: MAX_POINTS }, { rethrow: true })
        if (result === null) throw new Error(`device ${id}: ${key} unreadable`)
        return result
      }
      const total = async (id: number, field: string): Promise<number | null> => {
        const result = await read(id, `${PUMP_PREFIX}${field}`)
        return result.truncated === true ? null : counterDayTotal(result.series[0] ?? null, from)
      }
      // Another device, that this person may not be allowed to read: without it the day is still the system's own.
      const pumpTotals = async (id: number): Promise<NonNullable<Recorded['pump']>> => {
        try {
          const [thermalKwh, electricalKwh] = await Promise.all([total(id, 'thermalKwh'), total(id, 'electricalKwh')])
          return { thermalKwh, electricalKwh }
        } catch (error) {
          log.warn('device-page', 'the day of the linked heat pump could not be read', { tags: { deviceId: id }, error: error instanceof Error ? error.message : String(error) })
          return { thermalKwh: null, electricalKwh: null }
        }
      }
      const results = Promise.all(fields.map(async (field) => [field, await read(deviceId, `${ENERGY_PREFIX}${field}`)] as const))
      const [own, pump] = await Promise.all([results, pumpId === null ? null : pumpTotals(pumpId)])
      return { results: Object.fromEntries(own), pump }
    },
  })
  if (data !== undefined) {
    const pump = data.pump === null ? null : { deviceId: pumpId, status: null, ...data.pump }
    return { status: 'ok', day: { reading: dayReading(data.results, status, pump, { from, to }), pump } }
  }
  return isError && !isFetching ? { status: 'error', retry: () => void refetch() } : { status: 'pending' }
}
