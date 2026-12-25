/**
 * The read of what one person may choose for their own row of a device (planning#1543), shared by the sheet that offers
 * it and by the rows, which draw a chosen value only while the device offers it. One cache for both.
 */
import { TileChoiceOptionsSchema, type TileChoiceOptions } from '@dominevo/types/client'

import { capQuery } from '../data/cap-query.js'
import type { HeroLocale } from '../hero/hero-view.js'
import { log } from '../lib/logger.js'
import { TILE_CHOICE_ROOT } from './tile-choice-keys.js'

/** The hub's answer, checked: `null` is the hub saying the device offers no choice. */
export function parsedOptions(raw: unknown, deviceId: number): TileChoiceOptions | null {
  if (raw === null) return null
  const parsed = TileChoiceOptionsSchema.safeParse(raw)
  if (!parsed.success) {
    log.warn('device-tile-choice', 'the hub answered a tile choice this viewer cannot read', { deviceId })
    throw new Error('unreadable tile choice')
  }
  return parsed.data
}

export interface OwnOptionsQuery {
  readonly queryKey: readonly unknown[]
  readonly retry: false
  readonly queryFn: () => Promise<TileChoiceOptions | null>
}

/** Rejects on a hub without the method: that is "unknown", never "nothing offered". */
export function ownOptionsQuery(client: Record<string, unknown> | null, locale: HeroLocale, deviceId: number): OwnOptionsQuery {
  return {
    queryKey: [...TILE_CHOICE_ROOT, 'own', locale, deviceId],
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      return parsedOptions(await capQuery(client, 'deviceTiles', 'getOwnTileChoiceOptions', { deviceId, locale }, { rethrow: true }), deviceId)
    },
  }
}
