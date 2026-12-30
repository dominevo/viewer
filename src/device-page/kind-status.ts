/**
 * kind-status — what a device's own capability says of it (planning#1422), for the kinds whose hero model has only a
 * summary: a weather station, a pet feeder, a pet fountain, a firmware update, an event source, a workload, an energy system,
 * a weather source, a notifier, a vehicle. Read with `getStatus`, like every other status of the app, and with it which commands the device implements. A gateway and
 * a container have no capability of their own; what they, and some of the others, need besides is in `kind-reads.ts`.
 *
 * A read that failed never takes the place of an answer: the last good one stays. A status that was never read is `null`, and
 * the page then claims no reading; a field that is missing is `null` too.
 */
import { useEffect } from 'react'
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'
import { z } from 'zod'

import { useConnection } from '../connection/ConnectionProvider.js'
import { useLiveSystem } from '../connection/use-live-system.js'
import { capQuery, isCapClient } from '../data/cap-query.js'
import { RECONCILE_MS } from '../data/reconcile.js'
import { log } from '../lib/logger.js'
import { DEVICE_EXTRAS_ROOT } from './history/past-keys.js'
import { KIND_READS, type KindReadInput } from './kind-reads.js'

/** The capabilities each kind is read from; the first is the one that makes it this kind. Empty = no capability does. */
export const STATUS_CAPS: Readonly<Record<string, readonly string[]>> = {
  'weather-station': ['weather-station'],
  'pet-feeder': ['pet-feeder'],
  'pet-fountain': ['pet-fountain', 'pump-cycle'],
  update: ['update'],
  'event-emitter': ['event-emitter'],
  workload: ['workload'],
  'energy-system': ['energy-system'],
  weather: ['weather'],
  notifier: ['notifier'],
  vehicle: ['vehicle'],
  gateway: [],
  container: [],
}
/** The kinds read here; the hero model describes every other one in full. */
export const isStatusKind = (type: string): boolean => Object.prototype.hasOwnProperty.call(STATUS_CAPS, type)

type Client = Record<string, unknown>

/** The status of each capability above; every read answers `null` when it failed. */
const STATUS_READS: Readonly<Record<string, (client: Client, deviceId: number) => Promise<unknown>>> = {
  'weather-station': (client, deviceId) => capQuery(client, 'weatherStation', 'getStatus', { deviceId }),
  'pet-feeder': (client, deviceId) => capQuery(client, 'petFeeder', 'getStatus', { deviceId }),
  'pet-fountain': (client, deviceId) => capQuery(client, 'petFountain', 'getStatus', { deviceId }),
  'pump-cycle': (client, deviceId) => capQuery(client, 'pumpCycle', 'getStatus', { deviceId }),
  update: (client, deviceId) => capQuery(client, 'update', 'getStatus', { deviceId }),
  'event-emitter': (client, deviceId) => capQuery(client, 'eventEmitter', 'getStatus', { deviceId }),
  workload: (client, deviceId) => capQuery(client, 'workload', 'getStatus', { deviceId }),
  'energy-system': (client, deviceId) => capQuery(client, 'energySystem', 'getStatus', { deviceId }),
  weather: (client, deviceId) => capQuery(client, 'weather', 'getStatus', { deviceId }),
  notifier: (client, deviceId) => capQuery(client, 'notifier', 'getStatus', { deviceId }),
  vehicle: (client, deviceId) => capQuery(client, 'vehicle', 'getStatus', { deviceId }),
}

export interface StatusAnswer {
  /** By capability, and by the names of `kind-reads.ts`, as the hub last sent it; `null` = it was never read. */
  readonly status: Readonly<Record<string, unknown>>
  /** The capabilities the device is bound to, with the methods each implements; `null` = it does not say, so all. */
  readonly methods: ReadonlyMap<string, readonly string[] | null>
}

export const implementsMethod = ({ methods }: StatusAnswer, cap: string, method: string): boolean => {
  const stated = methods.get(cap)
  return stated === null || stated?.includes(method) === true
}

const BindingsSchema = z.object({ entries: z.array(z.object({ capName: z.string(), implementedMethods: z.array(z.string()).optional() })) })

/** `null` = the answer cannot be read, which is not "bound to nothing". */
export function readBindings(raw: unknown): StatusAnswer['methods'] | null {
  const parsed = BindingsSchema.safeParse(raw)
  return parsed.success ? new Map(parsed.data.entries.map((entry) => [entry.capName, entry.implementedMethods ?? null])) : null
}

/** Only an administrator is told a gateway's own page. */
const isToldMore = (type: string, admin: boolean): boolean => admin && type === 'gateway'
/** Under `cap-status`: a change of the device reads it again. */
export const kindStatusKey = (deviceId: number, type: string, admin = false): readonly unknown[] => ['v2', 'cap-status', 'device-page', String(deviceId), type, ...(isToldMore(type, admin) ? ['admin'] : [])]
export const bindingsKey = (deviceId: number): readonly unknown[] => ['v2', 'device-page', 'bindings', String(deviceId)]
const BINDINGS_STALE_MS = 60_000

function useClient(): { readonly client: Client | null; readonly connected: boolean } {
  const { controller, state } = useConnection()
  const client: unknown = useLiveSystem(controller)?.trpcClient
  return { client: isCapClient(client) ? client : null, connected: state === 'connected' }
}

async function readMethods(client: Client | null, deviceId: number): Promise<StatusAnswer['methods']> {
  if (client === null) throw new Error('not connected')
  const methods = readBindings(await capQuery(client, 'deviceManager', 'getBindings', { deviceId }, { rethrow: true }))
  if (methods === null) throw new Error(`device ${deviceId}: bindings unreadable`)
  return methods
}

const HELD_STALE_MS = 60_000
/** A read that failed is not sent again at each change of any device either. */
const HELD_RETRY_MS = 10_000
/** Longer than the page waits between its own reads: until then the last answer can stand in for one that failed. */
const HELD_KEPT_MS = 2 * RECONCILE_MS

function holding(queryClient: QueryClient): KindReadInput['held'] {
  return async <T,>(key: readonly (string | number)[], read: () => Promise<T>): Promise<T | null> => {
    const queryKey = [...DEVICE_EXTRAS_ROOT, ...key]
    const state = queryClient.getQueryState<T>(queryKey)
    if (state?.status === 'error' && Date.now() - state.errorUpdatedAt < HELD_RETRY_MS) return state.data ?? null
    try {
      return await queryClient.fetchQuery({ queryKey, queryFn: read, staleTime: HELD_STALE_MS, gcTime: HELD_KEPT_MS, retry: false })
    } catch {
      return queryClient.getQueryData<T>(queryKey) ?? null
    }
  }
}

/** Not asked for a kind the hero model describes in full. */
export function useKindStatus({ deviceId, type }: Pick<HeroModel, 'deviceId' | 'type'>, active: boolean, admin = false): UseQueryResult<StatusAnswer> {
  const { client, connected } = useClient()
  const queryClient = useQueryClient()
  const queryKey = kindStatusKey(deviceId, type, admin)
  return useQuery<StatusAnswer>({
    queryKey,
    enabled: active && connected && isStatusKind(type),
    staleTime: RECONCILE_MS,
    refetchInterval: RECONCILE_MS,
    queryFn: async () => {
      const methods = await readMethods(client, deviceId)
      if (client === null) throw new Error('not connected')
      const last = queryClient.getQueryData<StatusAnswer>(queryKey)?.status
      // Each read on its own: the one that failed keeps its last answer, the others are as fresh as they are.
      const kept = async (name: string, read: Promise<unknown>): Promise<readonly [string, unknown]> => [name, (await read) ?? last?.[name] ?? null]
      const bound = (STATUS_CAPS[type] ?? []).filter((cap) => methods.has(cap))
      const status = Object.fromEntries(await Promise.all(bound.map((cap) => kept(cap, STATUS_READS[cap]?.(client, deviceId) ?? Promise.resolve(null)))))
      const more = (KIND_READS[type] ?? []).map(({ name, read }) => kept(name, read({ client, deviceId, bound: (cap) => methods.has(cap), admin, status, last: last?.[name] ?? null, held: holding(queryClient) })))
      return { status: { ...status, ...Object.fromEntries(await Promise.all(more)) }, methods }
    },
  })
}

/**
 * Whether the device is bound to one of these capabilities (`webOnlyCaps`), which only the web card draws. Not asked when
 * there are none. `null` = that could not be read, `undefined` = not yet. An answer of an earlier opening counts only while
 * it is fresh.
 */
export function useBindsAny(deviceId: number, caps: readonly string[], active: boolean): boolean | null | undefined {
  const { client, connected } = useClient()
  const query = useQuery<StatusAnswer['methods']>({
    queryKey: bindingsKey(deviceId),
    enabled: active && caps.length > 0 && connected,
    staleTime: BINDINGS_STALE_MS,
    queryFn: () => readMethods(client, deviceId),
  })
  if (query.isError) return null
  const fresh = !query.isFetching && Date.now() - query.dataUpdatedAt < BINDINGS_STALE_MS
  return fresh && query.data !== undefined ? caps.some((cap) => query.data.has(cap)) : undefined
}

/**
 * Whether the device lists this method, or lists none of its methods. Not asked when `asked` is false. `null` = that could not
 * be read and is asked again, `undefined` = not yet.
 */
export function useImplements(deviceId: number, cap: string, method: string, asked: boolean): boolean | null | undefined {
  const { client, connected } = useClient()
  const { data, errorUpdateCount } = useQuery<StatusAnswer['methods']>({
    queryKey: bindingsKey(deviceId),
    enabled: asked && connected,
    staleTime: BINDINGS_STALE_MS,
    refetchInterval: ({ state }) => (state.data === undefined && state.status === 'error' ? HELD_RETRY_MS : false),
    queryFn: () => readMethods(client, deviceId),
  })
  // Counted, not the state of the query: that one says "pending" again at each new try.
  const failed = asked && data === undefined && errorUpdateCount > 0
  useEffect(() => {
    if (failed) log.warn('device-page', 'what the device implements could not be read: the control is drawn blocked', { tags: { deviceId }, cap, method })
  }, [failed, deviceId, cap, method])
  if (data === undefined) return failed ? null : undefined
  return implementsMethod({ status: {}, methods: data }, cap, method)
}

const reading = z.number().nullable().default(null)
const words = z.string().nullable().default(null)

export const FeederSchema = z.object({
  foodLevel: reading,
  bowlFood: reading,
  eating: z.boolean(),
  supportsMarkRefilled: z.boolean().default(false),
  food1: reading,
  food2: reading,
  lowFood: z.boolean(),
  batteryPower: reading,
  powerSource: words,
  feeding: z.boolean(),
  status: words,
  error: words,
  isDualHopper: z.boolean(),
  childLock: z.boolean(),
  indicatorLight: z.boolean(),
  feedSound: z.boolean(),
  volume: z.number(),
  lastFeedGrams: reading,
  lastFeedHopper1: reading,
  lastFeedHopper2: reading,
  lastFetchedAt: z.number().default(0),
})
export type FeederStatus = z.infer<typeof FeederSchema>

export const FountainSchema = z.object({ waterLevel: reading, waterVolume: reading, empty: z.boolean().nullable(), pumpRunning: z.boolean().nullable(), error: words, lastFetchedAt: z.number().default(0) })
export const CycleSchema = z.object({ enabled: z.boolean().nullable(), onTime: reading, offTime: reading })
export const UpdateSchema = z.object({ currentVersion: words, availableVersion: words, state: words, inProgress: z.boolean() })

const EventSchema = z.object({ id: z.string(), label: z.string(), source: z.object({ id: z.string(), label: z.string() }).optional() })
export type DeclaredEvent = z.infer<typeof EventSchema>
export const EventsSchema = z.object({
  eventTypes: z.array(z.string()),
  vocabulary: z.array(EventSchema).default([]),
  lastEvent: z.object({ eventType: z.string(), sourceId: z.string().optional(), timestamp: z.number() }).nullable(),
  eventCountSinceStart: z.number().nullable().default(null),
})
