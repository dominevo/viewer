/**
 * The areas as the device pickers read them (planning#961) - the viewer's side
 * of `PickerAreasRead`, the admin's `usePickerAreas`.
 *
 * Areas form a tree (an area may sit inside another). The walks over it
 * (`areaIncludes`, `areaPath`) are `@dominevo/types`' - but the bare entry may
 * not be imported for a VALUE here (`check-types-client-imports`) and `/client`
 * does not carry them yet, so the two small walks live below, iterative and
 * cycle-safe like the originals.
 *
 * `parsePickerAreas` is the wire boundary: each row arrives untyped and is
 * narrowed field by field, so its `Record<string, unknown>` view is the only
 * cast and nothing unchecked leaves it.
 *
 * A failure stays a FAILURE: an empty list would put every device under "No
 * area", a claim of absence from a read that did not answer (D315).
 */
import { useMemo } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import type { PickerArea, PickerAreasRead } from '../components/notifications/device-picker-model.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from './cap-query.js'
import { RECONCILE_MS } from './reconcile.js'

export const PICKER_AREAS_KEY = 'picker-areas'

/** The area and every descendant; an unknown id includes nothing. */
export function areaIncludes(areas: readonly PickerArea[], areaId: string): ReadonlySet<string> {
  const known = new Set(areas.map((area) => area.id))
  if (!known.has(areaId)) return new Set<string>()
  const out = new Set<string>([areaId])
  const queue = [areaId]
  while (queue.length > 0) {
    const current = queue.pop()
    for (const area of areas) {
      if (area.parentId === current && !out.has(area.id)) {
        out.add(area.id)
        queue.push(area.id)
      }
    }
  }
  return out
}

/** The chain from the root down to the area, root first; unknown id: `[]`. Stops on a cycle. */
export function areaPath(areas: readonly PickerArea[], areaId: string): readonly PickerArea[] {
  const byId = new Map(areas.map((area) => [area.id, area]))
  const chain: PickerArea[] = []
  const seen = new Set<string>()
  let current = byId.get(areaId)
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id)
    chain.unshift(current)
    current = current.parentId === null ? undefined : byId.get(current.parentId)
  }
  return chain
}

/** Reads the server's rows, dropping anything that is not a usable area. */
export function parsePickerAreas(raw: unknown): readonly PickerArea[] {
  if (!Array.isArray(raw)) return []
  const out: PickerArea[] = []
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue
    const { id, name, parentId } = row as Record<string, unknown>
    if (typeof id !== 'string' || id.length === 0) continue
    if (typeof name !== 'string' || name.trim().length === 0) continue
    out.push({
      id,
      name: name.trim(),
      parentId: typeof parentId === 'string' && parentId.length > 0 ? parentId : null,
    })
  }
  return out
}

/** An answered area list with its two walks. */
export function answeredAreas(areas: readonly PickerArea[]): PickerAreasRead {
  return {
    state: 'answered',
    areas,
    includes: (areaId) => areaIncludes(areas, areaId),
    path: (areaId) => areaPath(areas, areaId),
  }
}

/** The areas, failure kept as a failure - read only while `enabled`. */
export function usePickerAreas(enabled: boolean): UseQueryResult<readonly PickerArea[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly PickerArea[]>({
    queryKey: ['v2', PICKER_AREAS_KEY],
    enabled: enabled && state === 'connected',
    staleTime: RECONCILE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      // Documented boundary: the tRPC proxy is walked by path (see cap-query.ts).
      const raw: unknown = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'deviceManager',
        'listAreas',
        // `z.void()`: called with NO argument - a `{}` fails its validation.
        undefined,
        { rethrow: true },
      )
      if (!Array.isArray(raw)) throw new Error('listAreas answered without a list')
      return parsePickerAreas(raw)
    },
  })
}

/**
 * The areas read as the pickers judge it (`PickerAreasRead`): answered, failed
 * or still pending - a failure is kept as a failure, never an empty list (D315).
 */
export function usePickerAreasRead(enabled: boolean): PickerAreasRead {
  const read = usePickerAreas(enabled)
  return useMemo((): PickerAreasRead => {
    if (read.data !== undefined) return answeredAreas(read.data)
    return read.isError ? { state: 'failed' } : { state: 'pending' }
  }, [read.data, read.isError])
}
