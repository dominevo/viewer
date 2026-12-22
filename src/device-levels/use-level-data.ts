/**
 * What the Row level reads for a list of devices: the hub's designs (one call per 32), the live tiles (one per 64)
 * and the readings the designs bind (one per 32). A device is `null` here until all it needs has ANSWERED with
 * something drawable: pending, failed, unavailable or a design this viewer cannot draw is the caller's present
 * row, never an empty one (not-yet-known is not absent).
 */
import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
import { parseRowDesign, type RowSpec } from './row-spec.js'
import type { LevelRowData, ReadValueResult } from './row-types.js'

type DesignsAnswer = CapOutput<'deviceTiles', 'getDeviceDesigns'>
type DesignEntry = Extract<DesignsAnswer['designs'][number], { unchanged: false }>
type ValueItem = CapInput<'deviceTiles', 'readValues'>['items'][number]

/** One device's drawable Row: its data and the slots the hub's design names. */
export interface LevelRow {
  readonly data: LevelRowData
  readonly spec: RowSpec
}

export interface LevelData {
  /** The Row of a device, or `null`: the caller draws its present row for it. */
  readonly rowOf: (deviceId: number) => LevelRow | null
}

function idsKey(ids: readonly number[]): readonly number[] {
  return [...new Set(ids)].sort((a, b) => a - b)
}

function knownVersions(previous: ReadonlyMap<number, DesignEntry> | undefined): Record<string, string> {
  const known: Record<string, string> = {}
  previous?.forEach((entry, id) => {
    known[String(id)] = entry.designVersion
  })
  return known
}

/**
 * The designs of `ids`, merged over what the client holds: `unchanged` keeps the held one, `failed` keeps it too
 * (the hub says retry), `unavailable` drops it. A chunk whose call threw is `failed` for its ids.
 */
function mergeDesigns(
  previous: ReadonlyMap<number, DesignEntry> | undefined,
  answers: readonly (DesignsAnswer | null)[],
): ReadonlyMap<number, DesignEntry> {
  const next = new Map<number, DesignEntry>(previous ?? [])
  for (const answer of answers) {
    if (answer === null) continue
    for (const entry of answer.designs) {
      if (!entry.unchanged) next.set(entry.deviceId, entry)
    }
    for (const id of answer.unavailable) next.delete(id)
  }
  return next
}

function useDesigns(ids: readonly number[]): ReadonlyMap<number, DesignEntry> | undefined {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const queryClient = useQueryClient()
  const key = [...LEVEL_DESIGNS_ROOT, locale, ids] as const
  const query = useQuery<ReadonlyMap<number, DesignEntry>>({
    queryKey: key,
    enabled: connected && ids.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: RECONCILE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const previous = queryClient.getQueryData<ReadonlyMap<number, DesignEntry>>(key)
      const known = knownVersions(previous)
      const settled = await Promise.allSettled(
        chunked(ids, DESIGNS_BATCH_MAX).map((chunk) =>
          capQuery(client, 'deviceTiles', 'getDeviceDesigns', { deviceIds: chunk, known, locale }, { rethrow: true }),
        ),
      )
      const answers = settled.map((s) => (s.status === 'fulfilled' ? s.value : null))
      if (answers.every((a) => a === null)) throw new Error('device designs are not available')
      if (answers.some((a) => a === null)) log.warn('device-levels', 'a getDeviceDesigns chunk failed; its rows keep what they had')
      return mergeDesigns(previous, answers)
    },
  })
  return query.data
}

function useTiles(ids: readonly number[]): ReadonlyMap<number, DeviceTile> | undefined {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const query = useQuery<ReadonlyMap<number, DeviceTile>>({
    queryKey: [...LEVEL_TILES_ROOT, 'tiles', locale, ids],
    enabled: connected && ids.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: RECONCILE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const out = new Map<number, DeviceTile>()
      await Promise.all(
        chunked(ids, TILES_BATCH_MAX).map(async (chunk) => {
          const answer = await capQuery(client, 'deviceTiles', 'getTiles', { deviceIds: chunk, locale }, { rethrow: true })
          if (answer === null || answer.unchanged) throw new Error('device tiles are not available')
          chunk.forEach((id, index) => {
            const tile = answer.tiles[index]
            if (tile !== undefined && tile !== null) out.set(id, tile)
          })
        }),
      )
      return out
    },
  })
  return query.data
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

function useValues(wanted: readonly Wanted[]): ReadonlyMap<number, ReadonlyMap<string, ReadValueResult | null>> {
  const { client, connected } = useLevelClient()
  const query = useQuery<ReadonlyMap<number, ReadonlyMap<string, ReadValueResult | null>>>({
    queryKey: [...LEVEL_TILES_ROOT, 'values', wanted.map((w) => [w.deviceId, w.key, w.item.deviceId, w.item.cap, w.item.path])],
    enabled: connected && wanted.length > 0,
    staleTime: RECONCILE_MS,
    refetchInterval: RECONCILE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const out = new Map<number, Map<string, ReadValueResult | null>>()
      await Promise.all(
        chunked(wanted, VALUES_BATCH_MAX).map(async (chunk) => {
          const answer = await capQuery(client, 'deviceTiles', 'readValues', { items: chunk.map((w) => w.item) }, { rethrow: true })
          if (answer === null) return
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
  return query.data ?? EMPTY_VALUES
}

const EMPTY_VALUES: ReadonlyMap<number, ReadonlyMap<string, ReadValueResult | null>> = new Map()
const EMPTY_READINGS: ReadonlyMap<string, ReadValueResult | null> = new Map()

export function useLevelData(deviceIds: readonly number[]): LevelData {
  const ids = useMemo(() => idsKey(deviceIds), [deviceIds])
  const designs = useDesigns(ids)
  const tiles = useTiles(ids)
  const specs = useMemo(() => {
    const out = new Map<number, { readonly entry: DesignEntry; readonly spec: RowSpec }>()
    designs?.forEach((entry, id) => {
      if (entry.design.minRenderer !== undefined && entry.design.minRenderer > WIDGET_RENDERER_VERSION) return
      const spec = parseRowDesign(entry.design)
      if (spec !== null) out.set(id, { entry, spec })
    })
    return out
  }, [designs])
  const wanted = useMemo(() => wantedReadings(specs), [specs])
  const values = useValues(wanted)
  return useMemo(
    () => ({
      rowOf: (deviceId: number): LevelRow | null => {
        const held = specs.get(deviceId)
        const tile = tiles?.get(deviceId)
        if (held === undefined || tile === undefined) return null
        return {
          spec: held.spec,
          data: {
            design: held.entry.design,
            commands: held.entry.commands,
            controls: held.entry.controls,
            tile,
            values: values.get(deviceId) ?? EMPTY_READINGS,
          },
        }
      },
    }),
    [specs, tiles, values],
  )
}
