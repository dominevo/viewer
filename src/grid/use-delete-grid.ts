/**
 * use-delete-grid — Delete for a SAVED grid, from the grid builder
 * (planning#1199: the Grids list page that used to carry it is gone).
 *
 * The same app confirmation and copy the list card used (`useConfirm`,
 * destructive). On a yes the grid leaves the store, and the Wall's last-grid
 * memory is cleared if it pointed at it, so the next open falls back to the
 * default grid instead of a key that resolves to nothing.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { useConfirm } from '../components/ui/confirm.js'
import { useGridStore, type Grid } from '../store/grid-store.js'
import { useWallLastGridStore } from '../store/wall-last-grid-store.js'
import { ownGridKey } from './wall-grids.js'

/** Resolves true when the grid was deleted. */
export function useDeleteGrid(): (grid: Pick<Grid, 'id' | 'name'>) => Promise<boolean> {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const deleteGrid = useGridStore((s) => s.deleteGrid)
  const forgetGrid = useWallLastGridStore((s) => s.forget)
  return useCallback(
    async (grid) => {
      const ok = await confirm({
        title: t('v2.grids.deleteTitle'),
        message: t('v2.grids.deleteConfirm', { name: grid.name }),
        confirmLabel: t('common.delete'),
        cancelLabel: t('common.cancel'),
        destructive: true,
      })
      if (!ok) return false
      deleteGrid(grid.id)
      forgetGrid(ownGridKey(grid.id))
      return true
    },
    [confirm, t, deleteGrid, forgetGrid],
  )
}
