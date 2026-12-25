/** The reads of a device's past. A failed or unreadable answer is an error, never an empty past. */
import { useMemo } from 'react'
import { useInfiniteQuery, useQuery, type InfiniteData, type UseInfiniteQueryResult } from '@tanstack/react-query'

import { useConnection } from '../../connection/ConnectionProvider.js'
import { capQuery, isCapClient, isRecord } from '../../data/cap-query.js'
import { useIsAdmin } from '../../data/use-me.js'
import { log } from '../../lib/logger.js'
import type { ActorNames } from './operation-model.js'
import { DEVICE_PAST_ROOT } from './past-keys.js'
import { parseOperations, type Operation, type OperationsPage } from './operation-parse.js'
import { parseRuns, type RunsPage } from './run-model.js'

const OPERATIONS_PAGE = 30
const RUNS_PAGE = 5
const NAMES_STALE_MS = 5 * 60_000

type Client = Record<string, unknown>

/** The hub's client, or a throw: a read with no connection is a failed read, never an empty one. */
export function useClientOrThrow(): () => Client {
  const { controller } = useConnection()
  return () => {
    const client: unknown = controller.getSystem()?.trpcClient
    if (!isCapClient(client)) throw new Error('not connected')
    return client
  }
}

export function readable<T>(what: string, deviceId: number, parsed: T | null): T {
  if (parsed !== null) return parsed
  log.warn('device-page', `${what} answer unreadable`, { tags: { deviceId } })
  throw new Error(`${what} unreadable`)
}

export function useOperations(deviceId: number): UseInfiniteQueryResult<InfiniteData<OperationsPage>> {
  const client = useClientOrThrow()
  const { state } = useConnection()
  return useInfiniteQuery({
    queryKey: [...DEVICE_PAST_ROOT, 'operations', deviceId],
    enabled: state === 'connected',
    // A command given on the page a moment ago is in the list when it opens.
    staleTime: 0,
    initialPageParam: null as string | null,
    getNextPageParam: (last: OperationsPage) => last.nextCursor,
    queryFn: async ({ pageParam }) => {
      const input = { deviceId, limit: OPERATIONS_PAGE, ...(pageParam === null ? {} : { cursor: pageParam }) }
      return readable('listTransitions', deviceId, parseOperations(await capQuery(client(), 'deviceTransitions', 'listTransitions', input, { rethrow: true })))
    },
  })
}

export function useRuns(deviceId: number, enabled: boolean): UseInfiniteQueryResult<InfiniteData<RunsPage>> {
  const client = useClientOrThrow()
  const { state } = useConnection()
  return useInfiniteQuery({
    queryKey: [...DEVICE_PAST_ROOT, 'runs', deviceId],
    enabled: enabled && state === 'connected',
    initialPageParam: null as string | null,
    getNextPageParam: (last: RunsPage) => last.nextCursor,
    queryFn: async ({ pageParam }) => {
      const input = { deviceId, limit: RUNS_PAGE, ...(pageParam === null ? {} : { cursor: pageParam }) }
      return readable('listRuns', deviceId, parseRuns(await capQuery(client(), 'deviceRuns', 'listRuns', input, { rethrow: true })))
    },
  })
}

type NameList = ReadonlyMap<string, string>

function namesIn(raw: unknown, at: (entry: Record<string, unknown>) => unknown): NameList {
  if (!Array.isArray(raw)) return new Map()
  return new Map(
    raw.flatMap((entry: unknown): readonly (readonly [string, string])[] => {
      const named = isRecord(entry) ? at(entry) : null
      return isRecord(named) && typeof named.id === 'string' && typeof named.name === 'string' && named.name !== '' ? [[named.id, named.name]] : []
    }),
  )
}

/** The names of the automations and addons in the rows. The hub tells them to an administrator only; anyone else reads the general word. */
export function useActorNames(operations: readonly Operation[]): ActorNames {
  const client = useClientOrThrow()
  const { state } = useConnection()
  const asked = useIsAdmin() && state === 'connected' && operations.some((op) => op.actor.kind === 'action' || op.actor.kind === 'addon')
  const { data } = useQuery({
    queryKey: [...DEVICE_PAST_ROOT, 'names'],
    enabled: asked,
    staleTime: NAMES_STALE_MS,
    queryFn: async () => {
      const node = client()
      const [actions, blocks, addons] = await Promise.all([capQuery(node, 'actions', 'list', {}), capQuery(node, 'coreBlocks', 'list', {}), capQuery(node, 'addons', 'list', {})])
      return { actions: namesIn(actions, (e) => e), blocks: namesIn(blocks, (e) => e), addons: namesIn(addons, (e) => e.manifest) }
    },
  })
  return useMemo(
    () => ({ action: (id) => data?.actions.get(id), automation: (id) => data?.blocks.get(id), addon: (id) => data?.addons.get(id) }),
    [data],
  )
}
