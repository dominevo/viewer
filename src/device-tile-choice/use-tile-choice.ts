/**
 * The hub side of the device page's Tile section (planning#1420): what the hub offers to choose for one device's tile,
 * the tile as it is drawn now, and the write of one pick.
 *
 * `getTileChoice` is operator-only, so it is asked only for a confirmed admin: anyone else stays `pending` and is
 * drawn nothing. A hub that has no such method throws, which is `unknown`, never "this device has no choice".
 */
import { useCallback, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { TileChoiceOptionsSchema, type DeviceTile, type TileChoiceOptions, type TileChoicePatch } from '@dominevo/types/client'

import { capMutateOrThrow, capQuery } from '../data/cap-query.js'
import { LEVEL_DESIGNS_ROOT, LEVEL_TILES_ROOT, useLevelClient } from '../device-levels/level-client.js'
import { heroLocale } from '../hero/hero-view.js'
import { log } from '../lib/logger.js'
import { tileChoiceState, type TileChoiceRead, type TileChoiceState } from './tile-choice-model.js'

export const TILE_CHOICE_ROOT = ['v2', 'device-tile-choice'] as const
/** Every hero surface reads tiles under this root; a new choice changes what they draw. */
const HERO_ROOT = ['v2', 'hero'] as const
const STALE_MS = 60_000

export interface UseTileChoiceOptions {
  /** The hub confirmed the session is an administrator. Not confirmed ⇒ nothing is asked. */
  readonly admin: boolean
}

/** The hub's answer, checked: `null` is the hub saying the device offers no choice. */
function parsedOptions(raw: unknown, deviceId: number): TileChoiceOptions | null {
  if (raw === null) return null
  const parsed = TileChoiceOptionsSchema.safeParse(raw)
  if (!parsed.success) {
    log.warn('device-tile-choice', 'the hub answered a tile choice this viewer cannot read', { deviceId })
    throw new Error('unreadable tile choice')
  }
  return parsed.data
}

export function useTileChoice(deviceId: number, { admin }: UseTileChoiceOptions): TileChoiceState {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const enabled = connected && admin
  const query = useQuery<TileChoiceOptions | null>({
    queryKey: [...TILE_CHOICE_ROOT, locale, deviceId],
    enabled,
    staleTime: STALE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      return parsedOptions(await capQuery(client, 'deviceTiles', 'getTileChoice', { deviceId, locale }, { rethrow: true }), deviceId)
    },
  })
  const read: TileChoiceRead =
    query.data !== undefined
      ? { status: 'answered', options: query.data }
      : enabled && query.isError
        ? { status: 'failed' }
        : { status: 'pending' }
  return tileChoiceState(read)
}

/** The device's tile as the hub draws it now; `undefined` until it answers, `null` when it has none. */
export function useTilePreview(deviceId: number): DeviceTile | null | undefined {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const query = useQuery<DeviceTile | null>({
    queryKey: [...LEVEL_TILES_ROOT, 'tile-preview', locale, deviceId],
    enabled: connected,
    staleTime: STALE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const answer = await capQuery(client, 'deviceTiles', 'getTiles', { deviceIds: [deviceId], locale }, { rethrow: true })
      // No `known` revision is sent, so `unchanged` cannot be the answer; it reads as "no tile" if it ever is.
      return answer === null || answer.unchanged ? null : (answer.tiles[0] ?? null)
    },
  })
  return query.data
}

export interface TileChoiceSave {
  /** Sends one pick; answers whether the hub took it. */
  readonly save: (patch: TileChoicePatch) => Promise<boolean>
  readonly saving: boolean
  readonly failed: boolean
}

export function useSaveTileChoice(deviceId: number): TileChoiceSave {
  const { client } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = useCallback(
    async (patch: TileChoicePatch): Promise<boolean> => {
      if (client === null) return false
      setSaving(true)
      setFailed(false)
      try {
        const answer = parsedOptions(await capMutateOrThrow(client, 'deviceTiles', 'setTileChoice', { deviceId, choice: patch, locale }), deviceId)
        queryClient.setQueryData([...TILE_CHOICE_ROOT, locale, deviceId], answer)
        // The tile changed for every surface that draws it, and so did the design it is drawn from.
        void queryClient.invalidateQueries({ queryKey: LEVEL_TILES_ROOT })
        void queryClient.invalidateQueries({ queryKey: LEVEL_DESIGNS_ROOT })
        void queryClient.invalidateQueries({ queryKey: HERO_ROOT })
        return true
      } catch (error: unknown) {
        log.warn('device-tile-choice', 'the hub refused a tile choice', {
          deviceId,
          error: error instanceof Error ? error.message : String(error),
        })
        setFailed(true)
        return false
      } finally {
        setSaving(false)
      }
    },
    [client, deviceId, locale, queryClient],
  )
  return { save, saving, failed }
}
