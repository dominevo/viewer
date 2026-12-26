/**
 * What became of the widget designs the phone last sent the watch (planning#1617), as the native bridge reports it: the
 * answer of a call, and a `watch-designs-state` event whenever it changes. Both are read as untrusted input.
 */
export const WATCH_DESIGNS_STATUSES = ['waiting', 'delivered', 'noWatch', 'notReady', 'failed'] as const
export type WatchDesignsStatus = (typeof WATCH_DESIGNS_STATUSES)[number]

export interface WatchDesignsSend {
  readonly status: WatchDesignsStatus
  /** Epoch milliseconds of the send (or of the attempt that could not be made). */
  readonly sentAt: number
}

export function parseWatchDesignsState(body: unknown): WatchDesignsSend | null {
  if (typeof body !== 'object' || body === null || Reflect.get(body, 'kind') !== 'watch-designs-state') return null
  const raw: unknown = Reflect.get(body, 'status')
  const status = WATCH_DESIGNS_STATUSES.find((known) => known === raw)
  const sentAt: unknown = Reflect.get(body, 'sentAt')
  if (status === undefined || typeof sentAt !== 'number' || !Number.isFinite(sentAt)) return null
  return { status, sentAt }
}
