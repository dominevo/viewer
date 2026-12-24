/**
 * What the Row level reads for a list of devices: the hub's designs (one call per 32), the live tiles (one per 64)
 * and the readings the designs bind (one per 32).
 *
 * Each device is `pending` until the hub has answered for it, `ready` with a drawable design and tile, or `legacy`
 * once the hub said `unavailable` / `failed` for it (or the call itself failed): only `legacy` is the caller's
 * present row, and `pending` is a placeholder, so a row is never drawn old-then-new. What the client already holds
 * for a device survives a change of the id list, so only a newly added device waits. A reading still pending or
 * failed is `null` in `LevelRowData.values` (unknown), never an empty map (no readings).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { WIDGET_RENDERER_VERSION, type DeviceTile } from '@dominevo/types/client'

import { capQuery } from '../data/cap-query.js'
import type { CapInput, CapOutput } from '../data/cap-types.js'
import { RECONCILE_MS } from '../data/reconcile.js'
import { heroLocale } from '../hero/hero-view.js'
import { log } from '../lib/logger.js'
import {
  chunked, DESIGNS_BATCH_MAX, LEVEL_DESIGNS_ROOT, LEVEL_TILES_ROOT, TILES_BATCH_MAX, useLevelClient, VALUES_BATCH_MAX,
} from './level-client.js'
import { LEVEL_RETRY } from './level-retry.js'
import { parseRowDesign, type RowSpec } from './row-spec.js'
import { choiceMapOf, designDeviceOf, designRounds, standInsKey, standInsOf, type DesignAsk, type StandIn } from './stand-in.js'
import type { LevelRowData, ReadValueResult } from './row-types.js'

type DesignsAnswer = CapOutput<'deviceTiles', 'getDeviceDesigns'>
type DesignEntry = Extract<DesignsAnswer['designs'][number], { unchanged: false }>
type ValueItem = CapInput<'deviceTiles', 'readValues'>['items'][number]

/** After the bounded retries a failed read is tried again every this long (and on reconnect / focus). */
const FAILED_REFETCH_MS = 30_000

/**
 * A row's design: the entry the hub answered (`null` = it has none, or could not project it) and the device it was
 * read for. A row whose tile stands in for a container is read for the child (planning#1420), so a design read for
 * another device than the tile now names is not this row's and is never drawn.
 */
interface DesignSlot {
  readonly entry: DesignEntry | null
  readonly device: number
}

interface Held<T> {
  readonly byId: ReadonlyMap<number, T>
  /** A chunk of the last read failed, so the next one comes sooner than the reconcile. */
  readonly partial: boolean
}

export type RowState = 'pending' | 'ready' | 'legacy'

/** One device's drawable Row: its data and the slots the hub's design names. */
export interface LevelRow {
  readonly data: LevelRowData
  readonly spec: RowSpec
}

export interface LevelData {
  /** The Row of a device that is `ready`, else `null`. */
  readonly rowOf: (deviceId: number) => LevelRow | null
  /** `pending`: draw a placeholder; `legacy`: the caller draws its present row. */
  readonly stateOf: (deviceId: number) => RowState
}

function idsKey(ids: readonly number[]): readonly number[] {
  return [...new Set(ids)].sort((a, b) => a - b)
}

/** The versions held of the designs one call asks, by the device asked: only a design read for that same device counts. */
function knownVersions(previous: ReadonlyMap<number, DesignSlot> | undefined, asks: readonly DesignAsk[]): Record<string, string> {
  const known: Record<string, string> = {}
  for (const ask of asks) {
    const slot = previous?.get(ask.pick)
    if (slot !== undefined && slot.entry !== null && slot.device === ask.device) known[String(ask.device)] = slot.entry.designVersion
  }
  return known
}

/**
 * The designs of the asked rows over what the client holds: `unchanged` keeps the held one, `failed` keeps it too (the
 * hub says retry) and is `null` when nothing is held, `unavailable` is `null`. A chunk whose call threw is `failed` for
 * its rows. What is held counts only when it was read for the device asked now.
 */
function mergeDesigns(
  previous: ReadonlyMap<number, DesignSlot> | undefined,
  chunks: readonly (readonly DesignAsk[])[],
  answers: readonly (DesignsAnswer | null)[],
): Held<DesignSlot> {
  const next = new Map<number, DesignSlot>()
  let partial = false
  chunks.forEach((chunk, index) => {
    const answer = answers[index] ?? null
    if (answer === null) partial = true
    if (answer !== null && answer.failed.length > 0) partial = true
    const fresh = new Map<number, DesignEntry>()
    answer?.designs.forEach((entry) => {
      if (!entry.unchanged) fresh.set(entry.deviceId, entry)
    })
    for (const ask of chunk) {
      const entry = fresh.get(ask.device)
      const held = previous?.get(ask.pick)
      if (entry !== undefined) next.set(ask.pick, { entry, device: ask.device })
      else if (answer !== null && answer.unavailable.includes(ask.device)) next.set(ask.pick, { entry: null, device: ask.device })
      else next.set(ask.pick, { entry: held !== undefined && held.device === ask.device ? held.entry : null, device: ask.device })
    }
  })
  return { byId: next, partial }
}

function refetchIn(partial: boolean | undefined, failed: boolean): number {
  return partial === true || failed ? FAILED_REFETCH_MS : RECONCILE_MS
}

interface DesignsHeld {
  readonly held: ReadonlyMap<number, DesignSlot> | undefined
  /** The read failed and nothing is held at all. */
  readonly failed: boolean
  /** The last read failed outright; what is held is what an earlier one answered. */
  readonly errored: boolean
}

function useDesigns(ids: readonly number[], standIns: ReadonlyMap<number, StandIn>): DesignsHeld {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const heldRef = useRef<ReadonlyMap<number, DesignSlot> | undefined>(undefined)
  const query = useQuery<Held<DesignSlot>>({
    queryKey: [...LEVEL_DESIGNS_ROOT, locale, ids, standInsKey(standIns)],
    enabled: connected && ids.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: (q) => refetchIn(q.state.data?.partial, q.state.status === 'error'),
    placeholderData: keepPreviousData,
    ...LEVEL_RETRY,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const previous = heldRef.current
      const chunks = designRounds(ids, standIns, DESIGNS_BATCH_MAX)
      const settled = await Promise.allSettled(
        chunks.map((chunk) => {
          const choiceFrom = choiceMapOf(chunk)
          return capQuery(
            client,
            'deviceTiles',
            'getDeviceDesigns',
            {
              deviceIds: chunk.map((ask) => ask.device),
              known: knownVersions(previous, chunk),
              ...(choiceFrom === undefined ? {} : { choiceFrom }),
              locale,
            },
            { rethrow: true },
          )
        }),
      )
      const answers = settled.map((s) => (s.status === 'fulfilled' ? s.value : null))
      if (answers.every((a) => a === null)) throw new Error('device designs are not available')
      if (answers.some((a) => a === null)) log.warn('device-levels', 'a getDeviceDesigns chunk failed; its rows keep what they had')
      return mergeDesigns(previous, chunks, answers)
    },
  })
  // The key changes when a stand-in appears or moves. A read that then fails outright has no data under the new key:
  // the last answer stays held, so the rows it covered keep their design (each slot says which device it was read for).
  const [last, setLast] = useState<ReadonlyMap<number, DesignSlot> | undefined>(undefined)
  const answered = query.data?.byId
  useEffect(() => {
    if (answered !== undefined) setLast(answered)
  }, [answered])
  const held = answered ?? last
  useEffect(() => {
    heldRef.current = held
  }, [held])
  return { held, failed: query.isError && held === undefined, errored: query.isError }
}

function useTiles(ids: readonly number[]): { readonly held: ReadonlyMap<number, DeviceTile> | undefined; readonly failed: boolean } {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const heldRef = useRef<ReadonlyMap<number, DeviceTile> | undefined>(undefined)
  const query = useQuery<Held<DeviceTile>>({
    queryKey: [...LEVEL_TILES_ROOT, 'tiles', locale, ids],
    enabled: connected && ids.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: (q) => refetchIn(q.state.data?.partial, q.state.status === 'error'),
    placeholderData: keepPreviousData,
    ...LEVEL_RETRY,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const previous = heldRef.current
      const chunks = chunked(ids, TILES_BATCH_MAX)
      const settled = await Promise.allSettled(
        chunks.map((chunk) => capQuery(client, 'deviceTiles', 'getTiles', { deviceIds: chunk, locale }, { rethrow: true })),
      )
      const out = new Map<number, DeviceTile>()
      let partial = false
      settled.forEach((result, index) => {
        const chunk = chunks[index] ?? []
        const answer = result.status === 'fulfilled' ? result.value : null
        if (answer === null || answer.unchanged) {
          // A failed chunk keeps what the client held for its ids; the other chunks are not blanked.
          partial = true
          for (const id of chunk) {
            const tile = previous?.get(id)
            if (tile !== undefined) out.set(id, tile)
          }
          return
        }
        chunk.forEach((id, i) => {
          const tile = answer.tiles[i]
          if (tile !== undefined && tile !== null) out.set(id, tile)
        })
      })
      if (settled.every((r) => r.status === 'rejected')) throw new Error('device tiles are not available')
      if (partial) log.warn('device-levels', 'a getTiles chunk failed; its rows keep what they had')
      return { byId: out, partial }
    },
  })
  const held = query.data?.byId
  useEffect(() => {
    heldRef.current = held
  }, [held])
  return { held, failed: query.isError && query.data === undefined }
}

interface Wanted {
  readonly deviceId: number
  readonly key: string
  readonly item: ValueItem
}

/** The readings the Row strips of these designs bind (a `device` source named by a state part). */
function wantedReadings(specs: ReadonlyMap<number, { readonly entry: DesignEntry; readonly spec: RowSpec }>): readonly Wanted[] {
  const out: Wanted[] = []
  specs.forEach(({ entry, spec }, deviceId) => {
    for (const part of spec.state) {
      const source = entry.design.sources.find((s) => s.key === part.bind)
      if (source === undefined || source.kind !== 'device') continue
      out.push({ deviceId, key: source.key, item: { deviceId: source.deviceId, cap: source.cap, path: source.path } })
    }
  })
  return out
}

type Readings = ReadonlyMap<number, ReadonlyMap<string, ReadValueResult | null>>

function useValues(wanted: readonly Wanted[]): Readings | undefined {
  const { client, connected } = useLevelClient()
  const query = useQuery<Readings>({
    queryKey: [...LEVEL_TILES_ROOT, 'values', wanted.map((w) => [w.deviceId, w.key, w.item.deviceId, w.item.cap, w.item.path])],
    enabled: connected && wanted.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: (q) => (q.state.status === 'error' ? FAILED_REFETCH_MS : RECONCILE_MS),
    placeholderData: keepPreviousData,
    ...LEVEL_RETRY,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const out = new Map<number, Map<string, ReadValueResult | null>>()
      await Promise.all(
        chunked(wanted, VALUES_BATCH_MAX).map(async (chunk) => {
          const answer = await capQuery(client, 'deviceTiles', 'readValues', { items: chunk.map((w) => w.item) }, { rethrow: true })
          if (answer === null) throw new Error('device readings are not available')
          chunk.forEach((w, index) => {
            const byKey = out.get(w.deviceId) ?? new Map<string, ReadValueResult | null>()
            byKey.set(w.key, answer.items[index] ?? null)
            out.set(w.deviceId, byKey)
          })
        }),
      )
      return out
    },
  })
  return query.data
}

/** The kinds a person commands. A cover is not here: its three buttons are always in the Row. */
const COMMANDED_KINDS: ReadonlySet<DeviceTile['kind']> = new Set<DeviceTile['kind']>([
  'light',
  'switch',
  'fan',
  'heater',
  'siren',
  'lock',
  'valve',
  'climate',
  'alarm',
  'action',
  'vacuum',
  'mower',
  'media',
  'humidifier',
  'water-heater',
  'appliance',
  'pet-feeder',
  'pet-fountain',
  'group',
])

/** The hub offers no primary while the state is unknown (or a lock is jammed), so the Row would have no command. */
function losesCommands(tile: DeviceTile): boolean {
  if (tile.primary !== null || !COMMANDED_KINDS.has(tile.kind)) return false
  return tile.state === 'unknown' || (tile.kind === 'lock' && tile.state === 'jammed')
}

const NO_READINGS: ReadonlyMap<string, ReadValueResult | null> = new Map()

export function useLevelData(deviceIds: readonly number[]): LevelData {
  const ids = useMemo(() => idsKey(deviceIds), [deviceIds])
  const { connected } = useLevelClient()
  // The tiles say which rows stand in for a container; the design of such a row is read for its child.
  const tiles = useTiles(ids)
  const standIns = useMemo(() => standInsOf(tiles.held), [tiles.held])
  const designs = useDesigns(ids, standIns)
  const specs = useMemo(() => {
    const out = new Map<number, { readonly entry: DesignEntry; readonly spec: RowSpec }>()
    designs.held?.forEach((slot, id) => {
      const entry = slot.entry
      // A design read for another device than the tile now names is not this row's.
      if (entry === null || slot.device !== designDeviceOf(id, standIns)) return
      if (entry.design.minRenderer !== undefined && entry.design.minRenderer > WIDGET_RENDERER_VERSION) return
      const spec = parseRowDesign(entry.design)
      if (spec !== null) out.set(id, { entry, spec })
    })
    return out
  }, [designs.held, standIns])
  const wanted = useMemo(() => wantedReadings(specs), [specs])
  const wantedIds = useMemo(() => new Set(wanted.map((w) => w.deviceId)), [wanted])
  const values = useValues(wanted)
  return useMemo(() => {
    const stateOf = (deviceId: number): RowState => {
      // No connection means no answer is coming: the present row, not a placeholder that never goes.
      if (!connected || designs.failed) return 'legacy'
      const slot = designs.held?.get(deviceId)
      // Not read yet, or read for another device than the tile now names: its own design is being read. When that
      // read failed there is nothing to wait for: the present row, never another device's design.
      if (slot === undefined || slot.device !== designDeviceOf(deviceId, standIns)) return designs.errored ? 'legacy' : 'pending'
      if (slot.entry === null || !specs.has(deviceId)) return 'legacy'
      const tile = tiles.held?.get(deviceId)
      // Commands stay available when the state is unknown (planning#1465): the present row keeps them.
      if (tile !== undefined) return losesCommands(tile) ? 'legacy' : 'ready'
      return tiles.failed || tiles.held !== undefined ? 'legacy' : 'pending'
    }
    return {
      stateOf,
      rowOf: (deviceId: number): LevelRow | null => {
        const held = specs.get(deviceId)
        const tile = tiles.held?.get(deviceId)
        if (held === undefined || tile === undefined || designs.failed) return null
        return {
          spec: held.spec,
          data: {
            design: held.entry.design,
            commands: held.entry.commands,
            controls: held.entry.controls,
            tile,
            values: wantedIds.has(deviceId) ? (values?.get(deviceId) ?? null) : NO_READINGS,
          },
        }
      },
    }
  }, [connected, designs, specs, standIns, tiles, values, wantedIds])
}
