/**
 * The hub's areas as the Cameras filter reads them (planning#1195).
 *
 * Areas form a tree; a camera carries an `areaId`. The filter offers an area
 * when it or a descendant holds a camera (`camera-areas.ts`).
 *
 * ## An older hub
 *
 * A hub without `deviceManager.listAreas` answers with an error; the query
 * fails and `data` stays undefined, which the screen reads as "area model not
 * in play" and keeps the label + site-zone rows. The failure is not rendered as
 * an empty answer.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import type { AreaView } from '../components/cameras/camera-areas.js'
import { drawableIcon } from '../components/cameras/location-icons.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from './cap-query.js'
import { RECONCILE_MS } from './reconcile.js'

export const CAMERA_AREAS_KEY = 'camera-areas'

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null
}

/** Reads the server's rows, skipping anything that is not a usable area.
 *  Exported for its own test: the parse is where a wire change would bite. */
export function parseCameraAreas(raw: unknown): readonly AreaView[] {
  if (!Array.isArray(raw)) return []
  const out: AreaView[] = []
  for (const row of raw) {
    if (!isRecord(row)) continue
    const { id, name, parentId, order } = row
    if (typeof id !== 'string' || id.length === 0) continue
    if (typeof name !== 'string' || name.trim().length === 0) continue
    out.push({
      id,
      name: name.trim(),
      parentId: typeof parentId === 'string' && parentId.length > 0 ? parentId : null,
      icon: drawableIcon(row.icon),
      order: typeof order === 'number' && Number.isFinite(order) ? order : null,
    })
  }
  return out
}

export function useCameraAreas(): UseQueryResult<readonly AreaView[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly AreaView[]>({
    queryKey: ['v2', CAMERA_AREAS_KEY],
    enabled: state === 'connected',
    staleTime: RECONCILE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const raw: unknown = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'deviceManager',
        'listAreas',
        // `z.void()`: called with NO argument - a `{}` fails its validation.
        undefined,
        { rethrow: true },
      )
      if (!Array.isArray(raw)) throw new Error('listAreas answered without a list')
      return parseCameraAreas(raw)
    },
  })
}
