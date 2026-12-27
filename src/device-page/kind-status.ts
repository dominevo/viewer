/**
 * kind-status — what a device's own capability says of it (planning#1422), for the kinds whose hero model has only a
 * summary: a weather station, a pet feeder, a pet fountain, a firmware update, an event source. Read with `getStatus`,
 * like every other status of the app, and with it which commands the device implements.
 *
 * A read that failed never takes the place of an answer: the last good one stays. A status that was never read is `null`, and
 * the page then claims no reading; a field that is missing is `null` too.
 */
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { HeroModel } from '@dominevo/types'
import { z } from 'zod'

import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery, isCapClient } from '../data/cap-query.js'
import { RECONCILE_MS } from '../data/reconcile.js'

/** The capabilities each kind is read from; the first is the one that makes it this kind. */
export const STATUS_CAPS: Readonly<Record<string, readonly [string, ...string[]]>> = {
  'weather-station': ['weather-station'],
  'pet-feeder': ['pet-feeder'],
  'pet-fountain': ['pet-fountain', 'pump-cycle'],
  update: ['update'],
  'event-emitter': ['event-emitter'],
}

type Client = Record<string, unknown>

/** The status of each capability above; every read answers `null` when it failed. */
const STATUS_READS: Readonly<Record<string, (client: Client, deviceId: number) => Promise<unknown>>> = {
  'weather-station': (client, deviceId) => capQuery(client, 'weatherStation', 'getStatus', { deviceId }),
  'pet-feeder': (client, deviceId) => capQuery(client, 'petFeeder', 'getStatus', { deviceId }),
  'pet-fountain': (client, deviceId) => capQuery(client, 'petFountain', 'getStatus', { deviceId }),
  'pump-cycle': (client, deviceId) => capQuery(client, 'pumpCycle', 'getStatus', { deviceId }),
  update: (client, deviceId) => capQuery(client, 'update', 'getStatus', { deviceId }),
  'event-emitter': (client, deviceId) => capQuery(client, 'eventEmitter', 'getStatus', { deviceId }),
}

export interface StatusAnswer {
  /** By capability, as the hub last sent it; `null` = it was never read. */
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

/** Under `cap-status`: a change of the device reads it again. */
export const kindStatusKey = (deviceId: number, type: string): readonly unknown[] => ['v2', 'cap-status', 'device-page', String(deviceId), type]
export const bindingsKey = (deviceId: number): readonly unknown[] => ['v2', 'device-page', 'bindings', String(deviceId)]
const BINDINGS_STALE_MS = 60_000

function useClient(): { readonly client: Client | null; readonly connected: boolean } {
  const { controller, state } = useConnection()
  const client: unknown = controller.getSystem()?.trpcClient
  return { client: isCapClient(client) ? client : null, connected: state === 'connected' }
}

async function readMethods(client: Client | null, deviceId: number): Promise<StatusAnswer['methods']> {
  if (client === null) throw new Error('not connected')
  const methods = readBindings(await capQuery(client, 'deviceManager', 'getBindings', { deviceId }, { rethrow: true }))
  if (methods === null) throw new Error(`device ${deviceId}: bindings unreadable`)
  return methods
}

/** Not asked for a kind the hero model describes in full. */
export function useKindStatus({ deviceId, type }: Pick<HeroModel, 'deviceId' | 'type'>, active: boolean): UseQueryResult<StatusAnswer> {
  const { client, connected } = useClient()
  const queryClient = useQueryClient()
  const caps = STATUS_CAPS[type]
  return useQuery<StatusAnswer>({
    queryKey: kindStatusKey(deviceId, type),
    enabled: active && connected && caps !== undefined,
    staleTime: RECONCILE_MS,
    refetchInterval: RECONCILE_MS,
    queryFn: async () => {
      const methods = await readMethods(client, deviceId)
      const bound = (caps ?? []).filter((cap) => methods.has(cap))
      const answers = await Promise.all(bound.map(async (cap) => [cap, client === null ? null : await STATUS_READS[cap]?.(client, deviceId)] as const))
      // Each capability on its own: the one that failed keeps its last answer, the others are as fresh as they are.
      const last = queryClient.getQueryData<StatusAnswer>(kindStatusKey(deviceId, type))?.status
      const read = answers.map(([cap, status]) => [cap, status ?? last?.[cap] ?? null] as const)
      return { status: Object.fromEntries(read), methods }
    },
  })
}

/**
 * Whether the device reports a position: the web card then has its map and its stays, which this page does not. `null` =
 * that could not be read, `undefined` = not yet. An answer of an earlier opening counts only while it is fresh.
 */
export function useLocates(deviceId: number, wanted: boolean): boolean | null | undefined {
  const { client, connected } = useClient()
  const query = useQuery<StatusAnswer['methods']>({
    queryKey: bindingsKey(deviceId),
    enabled: wanted && connected,
    staleTime: BINDINGS_STALE_MS,
    queryFn: () => readMethods(client, deviceId),
  })
  if (query.isError) return null
  const fresh = !query.isFetching && Date.now() - query.dataUpdatedAt < BINDINGS_STALE_MS
  return fresh ? query.data?.has('location') : undefined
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
