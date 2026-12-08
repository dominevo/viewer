/**
 * The site zones — named parts of the property that group locations.
 *
 * "Night zone" holds the bedrooms. They come BEFORE the locations in the
 * picker: a zone is the coarser question, and an operator looking for "upstairs"
 * should not have to press four rooms to get there.
 *
 * ## An older hub
 *
 * `deviceManager.listSiteZones` arrives with this feature. A hub that predates
 * it answers with an error and the query fails, which lands as an EMPTY list —
 * so the strip renders exactly what it rendered before zones existed. That is
 * the intended degradation, not a swallowed fault: there is nothing to report
 * to an operator whose hub simply has no zones yet.
 */
import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import type { ZoneView } from '../components/cameras/camera-locations.js'
import { drawableIcon, type DrawableLocationIcon } from '../components/cameras/location-icons.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQuery } from './cap-query.js'
import { RECONCILE_MS } from './reconcile.js'

export const SITE_ZONES_KEY = 'site-zones'

/** A zone, plus the glyph this build can draw for it. */
export interface SiteZoneView extends ZoneView {
  /** `null` when nobody chose one — NOT the fallback pin. Only one of those two
   *  is a choice, and the strip draws them differently. */
  readonly icon: DrawableLocationIcon | null
}

/** Reads the server's rows, dropping anything that is not a usable zone.
 *  Exported for its own test: the parse is where a wire change would bite. */
export function parseSiteZones(raw: unknown): readonly SiteZoneView[] {
  if (!Array.isArray(raw)) return []
  const out: SiteZoneView[] = []
  for (const row of raw) {
    if (typeof row !== 'object' || row === null) continue
    const rec = row as Record<string, unknown>
    const zoneKey = rec.zoneKey
    const label = rec.label
    // A zone with no key cannot be selected and a zone with no label cannot be
    // shown. Either way there is nothing to draw, so it is dropped rather than
    // rendered as a nameless chip the operator cannot reason about.
    if (typeof zoneKey !== 'string' || zoneKey.length === 0) continue
    if (typeof label !== 'string' || label.trim().length === 0) continue
    const locationKeys = Array.isArray(rec.locationKeys)
      ? rec.locationKeys.filter((k): k is string => typeof k === 'string')
      : []
    out.push({ zoneKey, label: label.trim(), icon: drawableIcon(rec.icon), locationKeys })
  }
  return out
}

export function useSiteZones(): UseQueryResult<readonly SiteZoneView[]> {
  const { controller, state } = useConnection()
  return useQuery<readonly SiteZoneView[]>({
    queryKey: ['v2', SITE_ZONES_KEY],
    enabled: state === 'connected',
    staleTime: RECONCILE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const raw: unknown = await capQuery(
        system.trpcClient as unknown as Record<string, unknown>,
        'deviceManager',
        'listSiteZones',
      )
      return parseSiteZones(raw)
    },
  })
}
