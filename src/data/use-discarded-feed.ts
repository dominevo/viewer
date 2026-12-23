/**
 * Unconfirmed (discarded) rows for the Library, merged under the confirmed feed.
 *
 * Its own cursor walk over `listRecentDiscardedTracks`: the confirmed feed's
 * paging, delta and ceiling logic is untouched, and a failure here is reported
 * by `failed` instead of being folded into "no rows". The two lists meet in
 * {@link mergeDiscardedRows}.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { registerEventsFeed } from '../events/events-feed-registry.js'
import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { log } from '../lib/logger.js'
import { BULK_QUERY_DEADLINE_MS, capQuery } from './cap-query.js'
import { toEventsTrackRows, type EventsTrackRow } from '../../shared/events/events-track-row.js'
import { isUnconfirmed } from '../../shared/events/events-discard.js'
import type { FeedTailReason } from '../../shared/events/events-feed.js'

const PAGE_SIZE = 200
/** A safety bound on pages walked for one view (the confirmed floor is the normal stop). */
const MAX_PAGES = 25

interface DiscardedPage {
  readonly rows: readonly EventsTrackRow[]
  readonly nextCursor: string | null
  readonly unsupported: boolean
}

/** Rows that carry no discard record are dropped: they would pose as confirmed. */
export function parseDiscardedPage(
  raw: unknown,
  nameById: ReadonlyMap<number, string>,
): { rows: EventsTrackRow[]; nextCursor: string | null } {
  if (typeof raw !== 'object' || raw === null) return { rows: [], nextCursor: null }
  const tracks: unknown = Reflect.get(raw, 'tracks')
  const next: unknown = Reflect.get(raw, 'nextCursor')
  return {
    rows: toEventsTrackRows(tracks, nameById).filter(isUnconfirmed),
    nextCursor: typeof next === 'string' ? next : null,
  }
}

/**
 * Confirmed rows first win a collision; the unconfirmed rows join in
 * newest-first order. While the confirmed feed still has older rows to load
 * (`tail !== 'exhausted'`), unconfirmed rows older than what it has loaded wait,
 * so the list never reaches deeper for one kind than for the other.
 */
export function mergeDiscardedRows(
  confirmed: readonly EventsTrackRow[],
  discarded: readonly EventsTrackRow[],
  tail: FeedTailReason,
): readonly EventsTrackRow[] {
  if (discarded.length === 0) return confirmed
  const have = new Set(confirmed.map((r) => `${r.deviceId}:${r.trackId}`))
  const floor =
    tail === 'exhausted'
      ? Number.NEGATIVE_INFINITY
      : confirmed.reduce((lo, r) => Math.min(lo, r.lastSeen), Number.POSITIVE_INFINITY)
  const extra = discarded.filter((r) => !have.has(`${r.deviceId}:${r.trackId}`) && r.lastSeen >= floor)
  if (extra.length === 0) return confirmed
  return [...confirmed, ...extra].sort((a, b) => b.lastSeen - a.lastSeen)
}

/**
 * Fold a freshly read newest page into the pages already walked. Fresh rows win
 * a clash; the older pages and their cursor chain are kept. When the fresh page
 * does not touch what is held (a gap), it replaces the lot: a hole in the
 * middle would be worse than a re-walk.
 */
export function foldNewestPage(
  old: InfiniteData<DiscardedPage, string | undefined>,
  fresh: DiscardedPage,
): InfiniteData<DiscardedPage, string | undefined> {
  const first = old.pages[0]
  if (first === undefined) return { pages: [fresh], pageParams: [undefined] }
  const key = (r: EventsTrackRow): string => `${r.deviceId}:${r.trackId}`
  const freshKeys = new Set(fresh.rows.map(key))
  const heldKeys = new Set(old.pages.flatMap((p) => p.rows.map(key)))
  const touches = fresh.nextCursor === null || fresh.rows.some((r) => heldKeys.has(key(r)))
  if (!touches) return { pages: [fresh], pageParams: [undefined] }
  const kept = first.rows.filter((r) => !freshKeys.has(key(r)))
  const pages = [{ ...first, rows: [...fresh.rows, ...kept] }, ...old.pages.slice(1)]
  return { pages, pageParams: old.pageParams }
}

export interface DiscardedFeedInput {
  readonly enabled: boolean
  readonly client: Record<string, unknown> | null
  readonly deviceIds: readonly number[]
  readonly showUnconfirmed: boolean
  readonly sinceMs: number
  readonly untilMs: number | undefined
  readonly nameById: ReadonlyMap<number, string>
  readonly confirmed: readonly EventsTrackRow[]
  readonly tail: FeedTailReason
  /** The Library is on screen: it is the cadence the confirmed feed refreshes on. */
  readonly screenActive: boolean
}

export interface DiscardedFeed {
  readonly rows: readonly EventsTrackRow[]
  /** The read failed — never to be shown as "nothing was discarded". */
  readonly failed: boolean
  readonly retry: () => void
  /** Re-read only the newest page and fold it in; older pages are not walked again. */
  readonly refresh: () => Promise<unknown>
  /** Older unconfirmed rows exist beyond what is loaded. */
  readonly hasMore: boolean
  readonly loadMore: () => void
}

export function useDiscardedFeed(input: DiscardedFeedInput): DiscardedFeed {
  const { enabled, client, deviceIds, showUnconfirmed, sinceMs, untilMs, nameById, confirmed, tail, screenActive } = input
  const idsKey = deviceIds.join(',')
  const readPage = useCallback(
    async (pageParam: string | undefined): Promise<DiscardedPage> => {
      if (client === null) return { rows: [], nextCursor: null, unsupported: false }
      try {
        const raw = await capQuery(
          client,
          'pipelineAnalytics',
          'listRecentDiscardedTracks',
          {
            deviceIds: [...deviceIds],
            since: sinceMs,
            ...(untilMs !== undefined ? { until: untilMs } : {}),
            limit: PAGE_SIZE,
            ...(pageParam !== undefined ? { cursor: pageParam } : {}),
            ...(showUnconfirmed ? {} : { notifiedOnly: true as const }),
          },
          { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true },
        )
        // A typed client with no such method answers null: an older hub.
        if (raw === null) return { rows: [], nextCursor: null, unsupported: true }
        return { ...parseDiscardedPage(raw, nameById), unsupported: false }
      } catch (err) {
        if (isMissingProcedureError(err)) return { rows: [], nextCursor: null, unsupported: true }
        log.warn('discarded-feed', 'listRecentDiscardedTracks failed', {
          deviceId: deviceIds[0],
          scope: deviceIds.length,
          error: err instanceof Error ? err.message : String(err),
        })
        throw err
      }
    },
    [client, deviceIds, sinceMs, untilMs, nameById, showUnconfirmed],
  )
  const queryKey = useMemo(
    () => ['v2', 'events-discarded', { idsKey, sinceMs, untilMs: untilMs ?? null, all: showUnconfirmed }],
    [idsKey, sinceMs, untilMs, showUnconfirmed],
  )
  const qc = useQueryClient()
  const query = useInfiniteQuery<DiscardedPage, Error, { pages: DiscardedPage[]; pageParams: unknown[] }, unknown[], string | undefined>({
    queryKey,
    enabled: enabled && client !== null && deviceIds.length > 0,
    initialPageParam: undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: ({ pageParam }) => readPage(pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })

  const loaded = useMemo(() => {
    const seen = new Set<string>()
    return (query.data?.pages.flatMap((p) => p.rows) ?? []).filter((r) => {
      const key = `${r.deviceId}:${r.trackId}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [query.data])
  const pageCount = query.data?.pages.length ?? 0
  const oldest = loaded.reduce((lo, r) => Math.min(lo, r.lastSeen), Number.POSITIVE_INFINITY)
  const confirmedFloor = confirmed.reduce((lo, r) => Math.min(lo, r.lastSeen), Number.POSITIVE_INFINITY)
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = query
  // Walk only until the unconfirmed rows reach as deep as the confirmed ones do;
  // an exhausted confirmed tail asks for nothing more by itself: the reader asks
  // for older ones (`loadMore`).
  const wantsMore = tail !== 'exhausted' && oldest > confirmedFloor
  useEffect(() => {
    if (wantsMore && hasNextPage && !isFetchingNextPage && !isError && pageCount < MAX_PAGES) void fetchNextPage()
  }, [wantsMore, hasNextPage, isFetchingNextPage, isError, pageCount, fetchNextPage])

  const refetch = query.refetch
  const refresh = useCallback(async (): Promise<void> => {
    if (!enabled || client === null || deviceIds.length === 0) return
    const current = qc.getQueryData<InfiniteData<DiscardedPage, string | undefined>>(queryKey)
    if (current === undefined) {
      await refetch()
      return
    }
    let fresh: DiscardedPage
    try {
      fresh = await readPage(undefined)
    } catch {
      return // already logged; the rows on screen stay
    }
    if (fresh.unsupported) return
    qc.setQueryData<InfiniteData<DiscardedPage, string | undefined>>(queryKey, (old) =>
      old === undefined ? old : foldNewestPage(old, fresh),
    )
  }, [enabled, client, deviceIds.length, qc, queryKey, refetch, readPage])

  const refreshRef = useRef(refresh)
  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])
  const refreshVoid = useCallback((): void => void refreshRef.current(), [])
  useEffect(() => {
    if (!screenActive || !enabled) return
    return registerEventsFeed({ refresh: refreshVoid, reload: refreshVoid })
  }, [screenActive, enabled, refreshVoid])
  const wasActive = useRef(screenActive)
  useEffect(() => {
    if (screenActive && !wasActive.current) refreshVoid()
    wasActive.current = screenActive
  }, [screenActive, refreshVoid])

  const loadMore = useCallback((): void => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])
  return {
    rows: loaded,
    failed: isError,
    retry: () => void refetch(),
    refresh,
    hasMore: hasNextPage,
    loadMore,
  }
}
