/**
 * What the Row level reads for a list of devices: the hub's designs (one call per 32), the live tiles (one per 64)
 * and the readings the designs bind (one per 32).
 *
 * Each device is `pending` until the hub has answered for it, `ready` with a drawable design and tile, or `legacy`
 * once the hub said `unavailable` / `failed` for it (or the call itself failed): only `legacy` is the caller's
 * present row, and `pending` is a placeholder, so a row is never drawn old-then-new; that holds while the app is
 * still connecting too. What the client already holds
 * for a device survives a change of the id list, so only a newly added device waits. A reading still pending or
 * failed is `null` in `LevelRowData.values` (unknown), never an empty map (no readings).
 *
 * A person's own choices (planning#1543) go with both reads and are part of their keys. While the read under a new
 * choice is on its way (or fails, and is tried again) the row keeps what it had; each held tile and design says which
 * choice it was read under, and that one is what its commands are sent with.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { WIDGET_RENDERER_VERSION, type DeviceTile, type TileChoice } from '@dominevo/types/client'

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
import { losesCommands } from './row-units.js'
import { useNotOffered } from './use-offered-values.js'
import {
  choiceMapOf,
  choicesField,
  choicesKey,
  designDeviceOf,
  designRounds,
  NO_CHOICES,
  standInsKey,
  standInsOf,
  type DesignAsk,
  type OwnChoices,
  type StandIn,
} from './stand-in.js'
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
  /** The person's own choice it was read under. */
  readonly choice?: TileChoice
}

/** A row's tile and the person's own choice it was read under. */
interface TileSlot {
  readonly tile: DeviceTile
  readonly choice?: TileChoice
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
  /** The person's own choice the tile was read under: a command of the tile is sent with it. */
  readonly choice?: TileChoice
  /** The one the design was read under: a control of the design is sent with it. */
  readonly designChoice?: TileChoice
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
  own: OwnChoices,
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
      const unchanged = answer?.designs.some((d) => d.unchanged && d.deviceId === ask.device) === true
      const choice = own.get(ask.pick)
      if (entry !== undefined) next.set(ask.pick, { entry, device: ask.device, choice })
      else if (answer !== null && answer.unavailable.includes(ask.device)) next.set(ask.pick, { entry: null, device: ask.device })
      else if (held === undefined || held.device !== ask.device) next.set(ask.pick, { entry: null, device: ask.device })
      // The hub says it is the same design under this choice too; a design merely kept keeps the choice it was read under.
      else next.set(ask.pick, unchanged ? { ...held, choice } : held)
    }
  })
  return { byId: next, partial }
}

function refetchIn(partial: boolean | undefined, failed: boolean): number {
  return partial === true || failed ? FAILED_REFETCH_MS : RECONCILE_MS
}

/** The answer now, else the last one there was. */
function useLastAnswer<T>(answered: ReadonlyMap<number, T> | undefined): ReadonlyMap<number, T> | undefined {
  const [last, setLast] = useState<ReadonlyMap<number, T> | undefined>(undefined)
  if (answered !== undefined && answered !== last) setLast(answered)
  return answered ?? last
}

interface DesignsHeld {
  readonly held: ReadonlyMap<number, DesignSlot> | undefined
  /** The read failed and nothing is held at all. */
  readonly failed: boolean
  /** The last read failed outright; what is held is what an earlier one answered. */
  readonly errored: boolean
}

function useDesigns(ids: readonly number[], standIns: ReadonlyMap<number, StandIn>, own: OwnChoices): DesignsHeld {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const heldRef = useRef<ReadonlyMap<number, DesignSlot> | undefined>(undefined)
  const query = useQuery<Held<DesignSlot>>({
    queryKey: [...LEVEL_DESIGNS_ROOT, locale, ids, standInsKey(standIns), choicesKey(ids, own)],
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
              ...choicesField(chunk, own),
              locale,
            },
            { rethrow: true },
          )
        }),
      )
      const answers = settled.map((s) => (s.status === 'fulfilled' ? s.value : null))
      if (answers.every((a) => a === null)) throw new Error('device designs are not available')
      if (answers.some((a) => a === null)) log.warn('device-levels', 'a getDeviceDesigns chunk failed; its rows keep what they had')
      return mergeDesigns(previous, chunks, answers, own)
    },
  })
  // The key changes when a stand-in appears or moves. A read that then fails outright has no data under the new key:
  // the last answer stays held, so the rows it covered keep their design (each slot says which device it was read for).
  const held = useLastAnswer(query.data?.byId)
  useEffect(() => {
    heldRef.current = held
  }, [held])
  return { held, failed: query.isError && held === undefined, errored: query.isError }
}

function useTiles(ids: readonly number[], own: OwnChoices): { readonly held: ReadonlyMap<number, TileSlot> | undefined; readonly failed: boolean } {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const heldRef = useRef<ReadonlyMap<number, TileSlot> | undefined>(undefined)
  const query = useQuery<Held<TileSlot>>({
    queryKey: [...LEVEL_TILES_ROOT, 'tiles', locale, ids, choicesKey(ids, own)],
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
        chunks.map((chunk) => {
          const asks = chunk.map((id) => ({ pick: id, device: id }))
          return capQuery(client, 'deviceTiles', 'getTiles', { deviceIds: chunk, ...choicesField(asks, own), locale }, { rethrow: true })
        }),
      )
      const out = new Map<number, TileSlot>()
      let partial = false
      settled.forEach((result, index) => {
        const chunk = chunks[index] ?? []
        const answer = result.status === 'fulfilled' ? result.value : null
        if (answer === null || answer.unchanged) {
          // A failed chunk keeps what the client held for its ids; the other chunks are not blanked.
          partial = true
          for (const id of chunk) {
            const slot = previous?.get(id)
            if (slot !== undefined) out.set(id, slot)
          }
          return
        }
        chunk.forEach((id, i) => {
          const tile = answer.tiles[i]
          if (tile !== undefined && tile !== null) out.set(id, { tile, choice: own.get(id) })
        })
      })
      if (settled.every((r) => r.status === 'rejected')) throw new Error('device tiles are not available')
      if (partial) log.warn('device-levels', 'a getTiles chunk failed; its rows keep what they had')
      return { byId: out, partial }
    },
  })
  // As for the designs: a read that fails outright under a new choice leaves the rows what they had.
  const held = useLastAnswer(query.data?.byId)
  useEffect(() => {
    heldRef.current = held
  }, [held])
  return { held, failed: query.isError && held === undefined }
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

const NO_READINGS: ReadonlyMap<string, ReadValueResult | null> = new Map()

function tilesOf(slots: ReadonlyMap<number, TileSlot> | undefined): ReadonlyMap<number, DeviceTile> | undefined {
  return slots === undefined ? undefined : new Map([...slots].map(([id, slot]) => [id, slot.tile]))
}

/** `choices`: the person's own, by row. A caller with none sends the hub exactly what it always sent. */
export function useLevelData(deviceIds: readonly number[], choices: OwnChoices = NO_CHOICES): LevelData {
  const ids = useMemo(() => idsKey(deviceIds), [deviceIds])
  const { connected, connecting } = useLevelClient()
  // The tiles say which rows stand in for a container; the design of such a row is read for its child.
  const tiles = useTiles(ids, choices)
  const standIns = useMemo(() => standInsOf(tilesOf(tiles.held)), [tiles.held])
  const designs = useDesigns(ids, standIns, choices)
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
  const notOffered = useNotOffered(ids, choices, RECONCILE_MS)
  return useMemo(() => {
    const stateOf = (deviceId: number): RowState => {
      // With no connection no answer is coming: the present row, not a placeholder that never goes, and not a state
      // that may be old. While the app connects one is: a placeholder, or what the client holds.
      if (!(connected || connecting) || designs.failed) return 'legacy'
      const slot = designs.held?.get(deviceId)
      // Not read yet, or read for another device than the tile now names: its own design is being read. When that
      // read failed there is nothing to wait for: the present row, never another device's design.
      if (slot === undefined || slot.device !== designDeviceOf(deviceId, standIns)) return designs.errored ? 'legacy' : 'pending'
      if (slot.entry === null || !specs.has(deviceId)) return 'legacy'
      const tile = tiles.held?.get(deviceId)?.tile
      // Commands stay available when the state is unknown (planning#1465): the Row draws the ones the hub sends for it
      // (planning#1540), and where it sends none the present row keeps them.
      if (tile !== undefined) return losesCommands(tile) ? 'legacy' : 'ready'
      return tiles.failed || tiles.held !== undefined ? 'legacy' : 'pending'
    }
    return {
      stateOf,
      rowOf: (deviceId: number): LevelRow | null => {
        const held = specs.get(deviceId)
        const slot = tiles.held?.get(deviceId)
        if (held === undefined || slot === undefined || designs.failed) return null
        const ownValue = notOffered.has(deviceId) ? undefined : slot.choice?.primaryValue
        return {
          spec: held.spec,
          choice: slot.choice,
          designChoice: designs.held?.get(deviceId)?.choice,
          data: {
            design: held.entry.design,
            commands: held.entry.commands,
            controls: held.entry.controls,
            tile: slot.tile,
            values: wantedIds.has(deviceId) ? (values?.get(deviceId) ?? null) : NO_READINGS,
            ...(ownValue === undefined ? {} : { ownValue }),
          },
        }
      },
    }
  }, [connected, connecting, designs, notOffered, specs, standIns, tiles, values, wantedIds])
}
