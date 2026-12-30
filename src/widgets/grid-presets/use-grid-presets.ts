/**
 * The data behind Settings -> Widgets -> Devices grids (planning#1431): the user's presets on the hub, one preset, the
 * save, the delete, and the tiles the preview draws. Nothing is written optimistically: the list is what the hub last
 * answered, and a save or delete refetches it. A read that failed is an error, never an empty list.
 */
import { createContext, useContext } from 'react'
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import type { DeviceTile } from '@dominevo/types/client'
import { useTranslation } from 'react-i18next'

import { useConfirm } from '../../components/ui/confirm.js'
import { useOptionalConnection } from '../../connection/ConnectionProvider.js'
import { useLiveSystem } from '../../connection/use-live-system.js'
import { capMutateOrThrow, capQuery, isCapClient } from '../../data/cap-query.js'
import { rereadWhenUnknown } from '../../data/reread-when-unknown.js'
import type { GridPreset, GridPresetInput, GridPresetSaveResult } from './grid-preset-types.js'

const KEY = ['v2', 'grid-presets'] as const
const TILES_STALE_MS = 15_000

/** A cap client drawn from fixtures (the grid screenshots, `app/dev/grid-presets.tsx`): when set, nothing reaches a hub. */
export const GridPresetsFixtureHub = createContext<Record<string, unknown> | null>(null)

function useClient(): { readonly client: Record<string, unknown> | null; readonly connected: boolean } {
  const fixture = useContext(GridPresetsFixtureHub)
  const connection = useOptionalConnection()
  const system = useLiveSystem(connection?.controller)
  if (fixture !== null) return { client: fixture, connected: true }
  if (connection === null) throw new Error('useConnection must be used within ConnectionProvider')
  return {
    client: system !== null && isCapClient(system.trpcClient) ? system.trpcClient : null,
    connected: connection.state === 'connected',
  }
}

/** The caller's presets. Pending, failed and empty are three different states of the query. */
export function useGridPresets(): UseQueryResult<readonly GridPreset[]> {
  const { client, connected } = useClient()
  return useQuery<readonly GridPreset[]>({
    queryKey: [...KEY, 'list'],
    enabled: connected,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const answer = await capQuery(client, 'deviceTiles', 'listGridPresets', {}, { rethrow: true })
      // The hub has no device-tiles cap: the list cannot be read, which is not "no presets".
      if (answer === null) throw new Error('device-tiles is not available')
      return answer.presets
    },
  })
}

/** One preset by id, read fresh (a reload after a stale save). `null` = deleted or not the caller's. */
export function useReloadGridPreset(): (id: string) => Promise<GridPreset | null> {
  const { client } = useClient()
  const queryClient = useQueryClient()
  return async (id) => {
    if (client === null) throw new Error('not connected')
    const answer = await capQuery(client, 'deviceTiles', 'getGridPreset', { id }, { rethrow: true })
    if (answer === null) throw new Error('device-tiles is not available')
    await queryClient.invalidateQueries({ queryKey: KEY })
    return answer.preset
  }
}

/** Saves one preset. Resolves the hub's answer (ok or a named refusal); a thrown store failure rejects. */
export function useSaveGridPreset(): UseMutationResult<GridPresetSaveResult, Error, GridPresetInput> {
  const { client } = useClient()
  const queryClient = useQueryClient()
  return useMutation<GridPresetSaveResult, Error, GridPresetInput>({
    mutationFn: async (preset) => {
      if (client === null) throw new Error('not connected')
      return capMutateOrThrow(client, 'deviceTiles', 'saveGridPreset', { preset })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
    onError: rereadWhenUnknown(queryClient, KEY),
  })
}

/** Deletes one preset; `deleted` is false when it was not the caller's or is already gone. */
export function useDeleteGridPreset(): UseMutationResult<boolean, Error, string> {
  const { client } = useClient()
  const queryClient = useQueryClient()
  return useMutation<boolean, Error, string>({
    mutationFn: async (id) => {
      if (client === null) throw new Error('not connected')
      const answer = await capMutateOrThrow(client, 'deviceTiles', 'deleteGridPreset', { id })
      return answer.deleted
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
    onError: rereadWhenUnknown(queryClient, KEY),
  })
}

/** What the preview knows of its devices: the tiles, and whether the hub has answered (`idle`: nothing to ask). */
export interface GridTiles {
  readonly tiles: ReadonlyMap<number, DeviceTile>
  readonly state: 'idle' | 'pending' | 'failed' | 'answered'
  readonly retry: () => void
}

/** The tiles of the devices a preview draws, by device id; a device the caller cannot read has none once answered. */
export function useGridTiles(deviceIds: readonly number[]): GridTiles {
  const { client, connected } = useClient()
  const { i18n } = useTranslation()
  const locale = i18n.language.startsWith('it') ? 'it' : 'en'
  const ids = [...deviceIds].sort((a, b) => a - b)
  const query = useQuery<readonly (DeviceTile | null)[]>({
    queryKey: [...KEY, 'tiles', locale, ids],
    enabled: connected && ids.length > 0,
    staleTime: TILES_STALE_MS,
    retry: false,
    queryFn: async () => {
      if (client === null) throw new Error('not connected')
      const answer = await capQuery(client, 'deviceTiles', 'getTiles', { deviceIds: ids, locale }, { rethrow: true })
      if (answer === null) throw new Error('device-tiles is not available')
      return answer.unchanged ? [] : answer.tiles
    },
  })
  const tiles = new Map<number, DeviceTile>()
  const answered = query.data ?? []
  ids.forEach((id, index) => {
    const tile = answered[index]
    if (tile !== undefined && tile !== null) tiles.set(id, tile)
  })
  const state = ids.length === 0 ? 'idle' : query.isError ? 'failed' : query.isSuccess ? 'answered' : 'pending'
  return { tiles, state, retry: () => void query.refetch() }
}

export type DeleteOutcome = 'deleted' | 'cancelled' | 'not-found'

/** Deletes a preset after a confirm that names it. `not-found`: the hub answered it was not the caller's or is already gone. */
export function useConfirmedDeleteGridPreset(): (preset: Pick<GridPreset, 'id' | 'name'>) => Promise<DeleteOutcome> {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const remove = useDeleteGridPreset()
  return async (preset) => {
    const yes = await confirm({
      title: t('v2.gridPresets.delete.title', { name: preset.name }),
      message: t('v2.gridPresets.delete.message'),
      confirmLabel: t('v2.gridPresets.delete.confirm'),
      destructive: true,
    })
    if (!yes) return 'cancelled'
    return (await remove.mutateAsync(preset.id)) ? 'deleted' : 'not-found'
  }
}
