/**
 * The data behind Settings -> Widgets -> Devices grids (planning#1431): the user's presets on the hub, one preset, the
 * save, the delete, and the tiles the preview draws. Nothing is written optimistically: the list is what the hub last
 * answered, and a save or delete refetches it. A read that failed is an error, never an empty list.
 */
import { useMutation, useQuery, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query'
import type { DeviceTile } from '@dominevo/types/client'
import { useTranslation } from 'react-i18next'

import { useConfirm } from '../../components/ui/confirm.js'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { capMutateOrThrow, capQuery, isCapClient } from '../../data/cap-query.js'
import type { GridPreset, GridPresetInput, GridPresetSaveResult } from './grid-preset-types.js'

const KEY = ['v2', 'grid-presets'] as const
const TILES_STALE_MS = 15_000

function useClient(): { readonly client: Record<string, unknown> | null; readonly connected: boolean } {
  const { controller, state } = useConnection()
  const system = controller.getSystem()
  return { client: system !== null && system !== undefined && isCapClient(system.trpcClient) ? system.trpcClient : null, connected: state === 'connected' }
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
  })
}

/** The tiles of the devices a preview draws, by device id; a device the caller cannot read has none. */
export function useGridTiles(deviceIds: readonly number[]): ReadonlyMap<number, DeviceTile> {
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
      if (answer === null || answer.unchanged) return []
      return answer.tiles
    },
  })
  const tiles = new Map<number, DeviceTile>()
  const answered = query.data ?? []
  ids.forEach((id, index) => {
    const tile = answered[index]
    if (tile !== undefined && tile !== null) tiles.set(id, tile)
  })
  return tiles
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
