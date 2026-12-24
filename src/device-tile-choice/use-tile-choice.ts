/**
 * The hub side of the device page's Tile section (planning#1420): what the hub offers to choose for one device's tile,
 * the tile as it is drawn now, and the write of one pick.
 *
 * `getTileChoice` is operator-only, so it is asked only for a confirmed admin, and what the cache holds is shown only
 * to one: anyone else stays `pending` and is drawn nothing. The cache is per session (`PER_SESSION_QUERY_PREFIXES`).
 * A hub that has no such method throws, which is `unknown`, never "this device has no choice".
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { TileChoiceOptionsSchema, type DeviceTile, type TileChoice, type TileChoiceOptions, type TileChoicePatch } from '@dominevo/types/client'

import { capMutateOrThrow, capQuery } from '../data/cap-query.js'
import { LEVEL_DESIGNS_ROOT, LEVEL_TILES_ROOT, useLevelClient } from '../device-levels/level-client.js'
import { heroLocale, type HeroLocale } from '../hero/hero-view.js'
import { log } from '../lib/logger.js'
import { TILE_CHOICE_ROOT } from './tile-choice-keys.js'
import { tileChoiceState, type TileChoiceRead, type TileChoiceState } from './tile-choice-model.js'

/** Every hero surface reads tiles under this root; a new choice changes what they draw. */
const HERO_ROOT = ['v2', 'hero'] as const
const STALE_MS = 60_000

type ChoiceKey = readonly [...typeof TILE_CHOICE_ROOT, HeroLocale, number]

const choiceKey = (locale: HeroLocale, deviceId: number): ChoiceKey => [...TILE_CHOICE_ROOT, locale, deviceId]

export interface UseTileChoiceOptions {
  /** The hub confirmed the session is an administrator. Not confirmed ⇒ nothing is asked and nothing held is shown. */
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

async function readChoice(client: Record<string, unknown> | null, deviceId: number, locale: HeroLocale): Promise<TileChoiceOptions | null> {
  if (client === null) throw new Error('not connected')
  return parsedOptions(await capQuery(client, 'deviceTiles', 'getTileChoice', { deviceId, locale }, { rethrow: true }), deviceId)
}

export function useTileChoice(deviceId: number, { admin }: UseTileChoiceOptions): TileChoiceState {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const query = useQuery<TileChoiceOptions | null>({
    queryKey: choiceKey(locale, deviceId),
    enabled: connected && admin,
    staleTime: STALE_MS,
    retry: false,
    queryFn: () => readChoice(client, deviceId, locale),
  })
  // An answer held from when the session was an administrator is not this session's to see.
  const read: TileChoiceRead = !admin
    ? { status: 'pending' }
    : query.data !== undefined
      ? { status: 'answered', options: query.data }
      : connected && query.isError
        ? { status: 'failed' }
        : { status: 'pending' }
  return tileChoiceState(read)
}

/**
 * What this person may choose for their own row of the device (planning#1543): the hub's options for the caller, with
 * the choice made for everybody as `stored`. Read again each time it is asked for; a hub without the method is
 * `unknown`, never "nothing offered".
 */
export function useOwnTileChoice(deviceId: number): TileChoiceState {
  const { client, connected } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const query = useQuery<TileChoiceOptions | null>({
    queryKey: [...TILE_CHOICE_ROOT, 'own', locale, deviceId],
    enabled: connected,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      return parsedOptions(await capQuery(client, 'deviceTiles', 'getOwnTileChoiceOptions', { deviceId, locale }, { rethrow: true }), deviceId)
    },
  })
  if (query.data !== undefined) return tileChoiceState({ status: 'answered', options: query.data })
  return tileChoiceState({ status: connected && query.isError ? 'failed' : 'pending' })
}

/** The device's tile as the hub draws it now. `answered` with `null`: the hub has no tile for it. */
export type TilePreviewRead =
  | { readonly status: 'pending' }
  | { readonly status: 'failed' }
  | { readonly status: 'answered'; readonly tile: DeviceTile | null }

export function useTilePreview(deviceId: number): TilePreviewRead {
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
  if (query.data !== undefined) return { status: 'answered', tile: query.data }
  return query.isError ? { status: 'failed' } : { status: 'pending' }
}

/**
 * How one pick ended. `saved`: the hub holds it. `refused`: the hub was read again and still holds the old choice.
 * `unknown`: the write failed and the hub could not be read again, so what it holds is not known. `busy`: another
 * pick is still in flight, this one was not sent. `dropped`: the hub or the session changed under the write.
 */
export type TileChoiceSaveOutcome = 'saved' | 'refused' | 'unknown' | 'busy' | 'dropped'

export interface TileChoiceSave {
  readonly save: (patch: TileChoicePatch) => Promise<TileChoiceSaveOutcome>
  /** A pick is in flight, or the hub is being read again after one failed: no other pick starts. */
  readonly saving: boolean
}

function sameChoice(a: TileChoice | null, b: TileChoice | null): boolean {
  const list = (ids: readonly string[] | undefined): string => (ids === undefined ? 'auto' : ids.join('\u0000'))
  return (
    a?.primaryValue === b?.primaryValue &&
    a?.primaryControl === b?.primaryControl &&
    list(a?.secondaryControls) === list(b?.secondaryControls)
  )
}

/** The tile changed (or may have) for every surface that draws it, and so did the design it is drawn from. */
function invalidateTiles(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: LEVEL_TILES_ROOT })
  void queryClient.invalidateQueries({ queryKey: LEVEL_DESIGNS_ROOT })
  void queryClient.invalidateQueries({ queryKey: HERO_ROOT })
}

export function useSaveTileChoice(deviceId: number): TileChoiceSave {
  const { client } = useLevelClient()
  const { i18n } = useTranslation()
  const locale = heroLocale(i18n.language)
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  // Two taps in one frame both see `saving === false`: the ref is what stops the second.
  const busy = useRef(false)
  // The hub this hook talks to NOW: an answer that comes back for another one is not written anywhere. A hub switch
  // takes this subtree away, so leaving is what ends it; mounting sets it again (an effect may run twice).
  const current = useRef<Record<string, unknown> | null>(client)
  useEffect(() => {
    current.current = client
    return () => {
      current.current = null
    }
  }, [client])
  const save = useCallback(
    async (patch: TileChoicePatch): Promise<TileChoiceSaveOutcome> => {
      if (client === null || busy.current) return 'busy'
      busy.current = true
      setSaving(true)
      const key = choiceKey(locale, deviceId)
      const before = queryClient.getQueryData<TileChoiceOptions | null>(key)?.stored ?? null
      const sameHub = (): boolean => current.current === client
      try {
        const answer = parsedOptions(await capMutateOrThrow(client, 'deviceTiles', 'setTileChoice', { deviceId, choice: patch, locale }), deviceId)
        if (!sameHub()) return 'dropped'
        queryClient.setQueryData(key, answer)
        invalidateTiles(queryClient)
        return 'saved'
      } catch (error: unknown) {
        log.warn('device-tile-choice', 'a tile choice write failed; reading the hub again', {
          deviceId,
          error: error instanceof Error ? error.message : String(error),
        })
        if (!sameHub()) return 'dropped'
        // The write may have been applied (an answer lost or unreadable): what the hub holds is read, not assumed.
        invalidateTiles(queryClient)
        try {
          const now = await queryClient.fetchQuery({ queryKey: key, queryFn: () => readChoice(client, deviceId, locale), staleTime: 0, retry: false })
          if (!sameHub()) return 'dropped'
          return sameChoice(before, now?.stored ?? null) ? 'refused' : 'saved'
        } catch {
          // Nothing held is trusted any more: the choice is unknown until the hub answers again.
          if (sameHub()) await queryClient.resetQueries({ queryKey: key })
          return 'unknown'
        }
      } finally {
        busy.current = false
        setSaving(false)
      }
    },
    [client, deviceId, locale, queryClient],
  )
  return { save, saving }
}
