/**
 * The reads of the charts. The hub decides who may read them: a person gets the devices they were given access to, and an
 * older hub answers administrators only. A refusal is an answer, never a failed read.
 */
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useConnection } from '../../../connection/ConnectionProvider.js'
import { isForbiddenError } from '../../../auth/forbidden.js'
import { capQuery } from '../../../data/cap-query.js'
import { DEVICE_PAST_ROOT } from '../past-keys.js'
import { readable, useClientOrThrow } from '../use-past.js'
import type { TimeWindow } from './chart-window.js'
import { inOrder, parseHistory, parseSeries, type HistoryAnswer, type Series } from './series.js'

const LIST_STALE_MS = 60_000
/** More than a phone is wide; a longer window comes back in coarser parts. */
const MAX_POINTS = 800

export type SeriesList =
  | { readonly status: 'pending' }
  /** This person may not read it. */
  | { readonly status: 'refused' }
  | { readonly status: 'error'; readonly retry: () => void }
  | { readonly status: 'ok'; readonly series: readonly Series[] }

export function useSeriesList(deviceId: number, language: string): SeriesList {
  const { t } = useTranslation()
  const client = useClientOrThrow()
  const { state } = useConnection()
  const { data, isError, refetch } = useQuery({
    queryKey: [...DEVICE_PAST_ROOT, 'series', deviceId, language],
    enabled: state === 'connected',
    staleTime: LIST_STALE_MS,
    queryFn: async (): Promise<readonly Series[] | 'refused'> => {
      try {
        return readable('listSeries', deviceId, parseSeries(await capQuery(client(), 'deviceHistory', 'listSeries', { deviceId }, { rethrow: true }), language, t('v2.devicePage.charts.energy')))
      } catch (error) {
        if (isForbiddenError(error)) return 'refused'
        throw error
      }
    },
  })
  if (data === 'refused') return { status: 'refused' }
  if (data !== undefined) return { status: 'ok', series: inOrder(data) }
  return isError ? { status: 'error', retry: () => void refetch() } : { status: 'pending' }
}

export type ChartRead = { readonly status: 'pending' } | { readonly status: 'refused' } | { readonly status: 'error'; readonly retry: () => void } | { readonly status: 'ok'; readonly answer: HistoryAnswer }

export const readKey = (deviceId: number, series: Series, { from, to }: TimeWindow): readonly unknown[] => [...DEVICE_PAST_ROOT, 'points', deviceId, series.id, to - from, from]

const FROM_AT = 6
const sameSpan = (a: readonly unknown[] | undefined, b: readonly unknown[]): boolean => a !== undefined && b.every((part, i) => i === FROM_AT || a[i] === part)

/**
 * One series over one window; `null` = not asked. A read that fails is its own card's, and leaves the others.
 * `keepDrawing`: the drawing stays while the same window a step on is read. Not where a step is another day: its date would
 * stand over the values of the day before, for as long as the hub is out of reach.
 */
export function useChartRead(deviceId: number, series: Series, window: TimeWindow | null, keepDrawing = true): ChartRead {
  const client = useClientOrThrow()
  const { state } = useConnection()
  const { from, to } = window ?? { from: 0, to: 0 }
  const { withheld } = series
  const queryKey = readKey(deviceId, series, { from, to })
  const { data, isError, refetch } = useQuery({
    queryKey,
    enabled: !withheld && window !== null && state === 'connected',
    staleTime: LIST_STALE_MS,
    // The next step of the same window keeps the drawing; another period starts from a placeholder.
    placeholderData: (previous: HistoryAnswer | 'refused' | undefined, asked: { readonly queryKey: readonly unknown[] } | undefined) => (keepDrawing && sameSpan(asked?.queryKey, queryKey) ? previous : undefined),
    queryFn: async (): Promise<HistoryAnswer | 'refused'> => {
      const input = { deviceId, key: series.key, scope: series.scope, from, to, resolution: 'auto', maxPoints: MAX_POINTS } as const
      try {
        return readable('history query', deviceId, parseHistory(await capQuery(client(), 'deviceHistory', 'query', input, { rethrow: true }), series.scope))
      } catch (error) {
        if (isForbiddenError(error)) return 'refused'
        throw error
      }
    },
  })
  if (withheld || data === 'refused') return { status: 'refused' }
  if (data !== undefined) return { status: 'ok', answer: data }
  return isError ? { status: 'error', retry: () => void refetch() } : { status: 'pending' }
}
