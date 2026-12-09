/**
 * use-nc-history — the History tab's read: an infinite query over
 * `nc.listHistory`, keyed on the scope (mine / everyone). `allUsers` is true
 * ONLY for a confirmed administrator who chose "Everyone"; the hub refuses it
 * for anyone else, so no other caller can reach the flag.
 *
 * A failed read is an ERROR, never an empty list (D315): the query throws and
 * the screen renders its own error state.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import type { NcHistoryEntry } from '@dominevo/types'
import { useScreenActive } from '../hooks/use-screen-active.js'
import { makeNcHistoryClient, type NcHistoryCursor, type NcHistoryPage } from './nc-history.js'
import { addonsCustomCall } from './use-notification-center.js'
import { useAdminVerdict } from './use-me.js'

export interface NcHistoryFeed {
  readonly entries: readonly NcHistoryEntry[]
  /** No page has answered yet (and none failed). */
  readonly isLoading: boolean
  readonly error: Error | null
  readonly hasNextPage: boolean
  readonly isFetchingNextPage: boolean
  readonly fetchNextPage: () => void
  readonly refetch: () => void
}

/**
 * `visible`: the History section is the one showing. The query refetches each
 * time the section becomes visible again (and the screen regains focus), so a
 * second visit is not a stale first one.
 */
export function useNcHistory(everyone: boolean, visible: boolean): NcHistoryFeed {
  const { controller, state } = useConnection()
  const verdict = useAdminVerdict()
  // Never `true` for anyone but a confirmed admin.
  const allUsers = everyone && verdict === 'admin'
  const query = useInfiniteQuery<NcHistoryPage, Error, { pages: NcHistoryPage[] }, readonly unknown[], NcHistoryCursor | null>({
    queryKey: ['v2', 'nc', 'history', allUsers ? 'all' : 'mine'],
    enabled: state === 'connected',
    staleTime: 30_000,
    initialPageParam: null,
    queryFn: async ({ pageParam }): Promise<NcHistoryPage> => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const client = makeNcHistoryClient({
        addonsCustomMutate: (args) => addonsCustomCall(system.trpcClient, args),
      })
      return client.listHistory(allUsers, pageParam ?? undefined)
    },
    getNextPageParam: (last) => last.next ?? undefined,
  })
  const screenActive = useScreenActive()
  const watching = visible && screenActive
  const wasWatching = useRef(watching)
  const { fetchNextPage: fetchNext, refetch: refetchQuery, hasNextPage, isFetchingNextPage } = query
  const answered = query.data !== undefined
  useEffect(() => {
    if (watching && !wasWatching.current && answered) void refetchQuery()
    wasWatching.current = watching
  }, [watching, answered, refetchQuery])
  const entries = useMemo<readonly NcHistoryEntry[]>(
    () => (query.data?.pages ?? []).flatMap((p) => [...p.entries]),
    [query.data],
  )
  // An answered page with no rows but a next cursor (a truncated scan) is NOT
  // an empty history: keep walking until a row or the end of the cursor.
  const walking = answered && entries.length === 0 && hasNextPage && query.error === null
  useEffect(() => {
    if (walking && !isFetchingNextPage) void fetchNext()
  }, [walking, isFetchingNextPage, fetchNext])
  const fetchNextPage = useCallback((): void => {
    if (hasNextPage && !isFetchingNextPage) void fetchNext()
  }, [fetchNext, hasNextPage, isFetchingNextPage])
  const refetch = useCallback((): void => {
    void refetchQuery()
  }, [refetchQuery])
  return {
    entries,
    isLoading: (query.data === undefined || walking) && query.error === null,
    error: query.error,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  }
}
