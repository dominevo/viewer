/**
 * use-media — the data hooks of the media surface over the `media-library`
 * capability (router key `mediaLibrary`). Every method is per-caller: a person
 * reads and writes only their own progress.
 *
 * An unanswered query is not an empty library: each hook returns the TanStack
 * result, and a failed read THROWS (`rethrow`) so a screen can say "could not
 * load" instead of painting an empty shelf.
 */
import { useCallback, useMemo } from 'react'
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capMutate, capQuery, BULK_QUERY_DEADLINE_MS, type CapQueryInput } from '../data/cap-query.js'
import { absoluteMediaPath } from '../data/event-media-url.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import {
  parseContinue,
  parseDetail,
  parsePage,
  parseProgress,
  parseSeasons,
  parseSummaryList,
  type MediaContinueEntry,
  type MediaItemDetail,
  type MediaItemPage,
  type MediaItemSummary,
  type MediaProgress,
  type MediaSeason,
} from './media-model.js'
import { nextUpHeads, selectNextEpisode, stampedWrite } from './media-progress.js'
import { raceCandidates } from '../connection/candidate-probe.js'
import { currentPageProtocol } from '../connection/endpoint-discovery.js'
import { fetchRoleEndpoints, raceDeps, resolveMediaOrigin } from './media-origin.js'
import { buildMediaUrls, type MediaUrls } from './media-urls.js'

export const MEDIA_CAP = 'mediaLibrary'
/** Every method this surface calls; the spec checks each against the capability the hub serves. */
export const MEDIA_METHODS = [
  'listContinue',
  'listRecentlyAdded',
  'listSeries',
  'listMovies',
  'search',
  'getItem',
  'listSeasons',
  'listEpisodes',
  'getProgress',
  'setProgress',
  'markWatched',
] as const
export const MEDIA_KEY = ['v2', 'media'] as const
export const HOME_ROW_LIMIT = 20
export const BROWSE_PAGE_LIMIT = 500

type Client = Record<string, unknown>

function useClientRef(): { readonly client: () => Client | null; readonly connected: boolean } {
  const { controller, state } = useConnection()
  const client = useCallback((): Client | null => {
    const system = controller.getSystem()
    return system === null || system === undefined ? null : (system.trpcClient as unknown as Client)
  }, [controller])
  return { client, connected: state === 'connected' }
}

async function read(client: Client | null, method: string, input: CapQueryInput): Promise<unknown> {
  if (client === null) throw new Error('not connected')
  const raw = await capQuery(client, MEDIA_CAP, method, input, { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true })
  // `capQuery` answers null for a hub with no such capability: the library is absent, never "empty".
  if (raw === null) throw new Error('media library not available')
  return raw
}

export type { MediaUrls } from './media-urls.js'

/**
 * The origin media is served from, resolved once per connection. Until the
 * answer lands (and for ever when there is none) it is the connected hub.
 */
function useMediaOrigin(serverUrl: string | null): string | null {
  const { client, connected } = useClientRef()
  const q = useQuery({
    queryKey: [...MEDIA_KEY, 'origin', serverUrl],
    enabled: connected && serverUrl !== null,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async (): Promise<string> => {
      const base = serverUrl as string
      const origin = await resolveMediaOrigin(base, {
        fetchRole: (roleId) => fetchRoleEndpoints(client(), roleId),
        race: (urls, timeoutMs) => raceCandidates(urls, timeoutMs, raceDeps()),
        pageProtocol: currentPageProtocol(),
      })
      return origin.url
    },
  })
  return q.data ?? serverUrl
}

export function useMediaUrls(): MediaUrls {
  const { serverUrl, bearer } = useThumbAuth()
  const origin = useMediaOrigin(serverUrl)
  return useMemo(() => buildMediaUrls({ serverUrl: origin, bearer }, absoluteMediaPath), [origin, bearer])
}

export function useContinue(): UseQueryResult<readonly MediaContinueEntry[]> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'continue'],
    enabled: connected,
    queryFn: async () => parseContinue(await read(client(), 'listContinue', { limit: HOME_ROW_LIMIT })),
  })
}

export function useRecentlyAdded(): UseQueryResult<readonly MediaItemSummary[]> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'recent'],
    enabled: connected,
    queryFn: async () => parseSummaryList(await read(client(), 'listRecentlyAdded', { limit: HOME_ROW_LIMIT })),
  })
}

export function useBrowse(kind: 'series' | 'movie'): UseQueryResult<MediaItemPage> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'browse', kind],
    enabled: connected,
    queryFn: async () => {
      const page = parsePage(await read(client(), kind === 'series' ? 'listSeries' : 'listMovies', { limit: BROWSE_PAGE_LIMIT }))
      if (page === null) throw new Error('unreadable page')
      return page
    },
  })
}

export function useMediaSearch(query: string): UseQueryResult<readonly MediaItemSummary[]> {
  const { client, connected } = useClientRef()
  const trimmed = query.trim()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'search', trimmed],
    enabled: connected && trimmed.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async () => parseSummaryList(await read(client(), 'search', { query: trimmed, limit: 60 })),
  })
}

export function useItem(itemId: string | null): UseQueryResult<MediaItemDetail | null> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'item', itemId],
    enabled: connected && itemId !== null,
    queryFn: async () => parseDetail(await read(client(), 'getItem', { itemId })),
  })
}

export function useSeasons(seriesId: string | null): UseQueryResult<readonly MediaSeason[]> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'seasons', seriesId],
    enabled: connected && seriesId !== null,
    queryFn: async () => parseSeasons(await read(client(), 'listSeasons', { seriesId })),
  })
}

export function useEpisodes(seriesId: string | null, seasonNumber: number | null): UseQueryResult<readonly MediaItemSummary[]> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'episodes', seriesId, seasonNumber],
    enabled: connected && seriesId !== null && seasonNumber !== null,
    queryFn: async () => parseSummaryList(await read(client(), 'listEpisodes', { seriesId, seasonNumber })),
  })
}

/** The caller's saved position in one item; the player resumes from it. */
export function useProgress(itemId: string | null): UseQueryResult<MediaProgress | null> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'progress', itemId],
    enabled: connected && itemId !== null,
    // The player owns the live position; the saved one is read once on open.
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => parseProgress(await read(client(), 'getProgress', { itemId })),
  })
}

/** The series behind a set of episodes (their title and poster), keyed by series id. */
export function useSeriesMap(ids: readonly (string | null)[]): ReadonlyMap<string, MediaItemDetail> {
  const { client, connected } = useClientRef()
  const unique = useMemo(() => [...new Set(ids.filter((id): id is string => id !== null))], [ids])
  const results = useQueries({
    queries: unique.map((itemId) => ({
      // Same key as `useItem`, so a series page already open answers this from cache.
      queryKey: [...MEDIA_KEY, 'item', itemId],
      enabled: connected,
      queryFn: async () => parseDetail(await read(client(), 'getItem', { itemId })),
    })),
  })
  return useMemo(() => {
    const out = new Map<string, MediaItemDetail>()
    for (const r of results) if (r.data !== undefined && r.data !== null) out.set(r.data.id, r.data)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.map((r) => r.dataUpdatedAt).join(',')])
}

type EpisodeRef = Pick<MediaItemSummary, 'id' | 'seriesId' | 'seasonNumber' | 'episodeNumber'>

/** The episode after `current`: the rest of its season, then the next season's first. */
async function fetchNextEpisode(c: Client | null, current: EpisodeRef): Promise<MediaItemSummary | null> {
  const seriesId = current.seriesId
  const season = current.seasonNumber
  if (seriesId === null || season === null) return null
  const same = parseSummaryList(await read(c, 'listEpisodes', { seriesId, seasonNumber: season }))
  const within = selectNextEpisode(current, same, [])
  if (within !== null) return within
  const following = parseSummaryList(await read(c, 'listEpisodes', { seriesId, seasonNumber: season + 1 }))
  return selectNextEpisode(current, [], following)
}

export function useNextEpisode(current: MediaItemDetail | null): UseQueryResult<MediaItemSummary | null> {
  const { client, connected } = useClientRef()
  return useQuery({
    queryKey: [...MEDIA_KEY, 'next', current?.id ?? null],
    enabled: connected && current !== null && current.kind === 'episode',
    queryFn: async () => (current === null ? null : fetchNextEpisode(client(), current)),
  })
}

/** How many series the "next episode" shelf follows. */
export const NEXT_UP_LIMIT = 8

/**
 * The next-episode shelf: for each series the caller has an episode in progress
 * in, the episode that follows it. One entry per series, in continue order.
 */
export function useNextUp(entries: readonly MediaContinueEntry[] | undefined): {
  readonly items: readonly MediaItemSummary[]
  readonly pending: boolean
} {
  const { client, connected } = useClientRef()
  const heads = useMemo(() => nextUpHeads(entries ?? [], NEXT_UP_LIMIT), [entries])
  const results = useQueries({
    queries: heads.map((head) => ({
      queryKey: [...MEDIA_KEY, 'next', head.id],
      enabled: connected,
      queryFn: async () => fetchNextEpisode(client(), head),
    })),
  })
  const items: MediaItemSummary[] = []
  for (const r of results) if (r.data !== undefined && r.data !== null) items.push(r.data)
  return { items, pending: entries === undefined || results.some((r) => r.isPending) }
}

export interface ProgressWrite {
  readonly itemId: string
  readonly positionMs: number
  readonly durationMs: number
}

export interface MediaProgressWriter {
  readonly write: (input: ProgressWrite) => Promise<MediaProgress | null>
  readonly markWatched: (itemId: string, watched: boolean) => Promise<MediaProgress | null>
}

/**
 * The two writes of the player. They are RPCs stamped with the client clock
 * (`updatedAt`): the hub keeps the later write, so a retry that arrives late
 * cannot rewind a position. A failed write resolves `null` and is retried by
 * the next tick; the shelves are re-asked once playback ends.
 */
export function useMediaProgressWriter(): MediaProgressWriter {
  const { client } = useClientRef()
  const queryClient = useQueryClient()
  const setProgress = useMutation({
    mutationFn: async (input: ProgressWrite): Promise<MediaProgress | null> => {
      const c = client()
      if (c === null) return null
      return parseProgress(await capMutate(c, MEDIA_CAP, 'setProgress', { ...stampedWrite(input, Date.now()) }))
    },
  })
  const mark = useMutation({
    mutationFn: async (input: { itemId: string; watched: boolean }): Promise<MediaProgress | null> => {
      const c = client()
      if (c === null) return null
      return parseProgress(await capMutate(c, MEDIA_CAP, 'markWatched', { ...stampedWrite(input, Date.now()) }))
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MEDIA_KEY })
    },
  })
  return useMemo(
    () => ({
      write: (input) => setProgress.mutateAsync(input).catch(() => null),
      markWatched: (itemId, watched) => mark.mutateAsync({ itemId, watched }).catch(() => null),
    }),
    [setProgress.mutateAsync, mark.mutateAsync],
  )
}

/** Re-ask every shelf and series page (after playback: the continue row and watched marks moved). */
export function useRefreshMedia(): () => void {
  const queryClient = useQueryClient()
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: MEDIA_KEY })
  }, [queryClient])
}
