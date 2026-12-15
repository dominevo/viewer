/**
 * GridSizesScreen — the ONE place a grid's per-camera sizes are edited
 * (planning#1211), opened from the layout menu's "Edit sizes".
 *
 * It lists the grid's cameras as SNAPSHOTS (no live stream) laid out by the
 * same packer the wall uses (`packCustomWall`), so the preview is the wall.
 * Edits go to a local draft (`tile-size-draft`): Cancel restores, Done writes
 * once. Sizes are per ORIENTATION — this screen edits the current one and
 * offers to copy the other. The live wall has no handles and stays locked.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { Button } from '../components/ui/Button.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { SizeEditorTile } from '../components/grid/SizeEditorTile.js'
import { useCameras } from '../data/use-cameras.js'
import { findServerGrid, useGridStore } from '../store/grid-store.js'
import { resolveGridLayout, useGridLocalStore } from '../store/grid-local-store.js'
import { useActiveServerId } from '../store/server-scope.js'
import { copyTileSizes, orientationOf, resolveTileSizes, withTileSizes } from '../store/grid-tile-sizes.js'
import { maxFactorFor, packCustomWall } from '../grid/tile-sizes.js'
import { isDirty, layoutAfterDone, openDraft, replaceDraft, resetAll, setFactor, settleDraft, type SizeDraft } from '../grid/tile-size-draft.js'

interface GridSizesScreenProps {
  readonly gridId: string
}

export function GridSizesScreen({ gridId }: GridSizesScreenProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const window = useWindowDimensions()
  const orientation = orientationOf(window.width, window.height)
  const other = orientation === 'landscape' ? 'portrait' : 'landscape'

  const grids = useGridStore((s) => s.grids)
  const hydrate = useGridStore((s) => s.hydrate)
  const setGridOptions = useGridStore((s) => s.setGridOptions)
  const setGridLayout = useGridLocalStore((s) => s.setGridLayout)
  const hydrateLocal = useGridLocalStore((s) => s.hydrate)
  const currentLayout = useGridLocalStore((s) => resolveGridLayout(s.local.byId[gridId], orientation))
  const serverId = useActiveServerId()
  const grid = useMemo(() => findServerGrid(grids, gridId, serverId), [grids, gridId, serverId])
  const { data: cameras = [] } = useCameras()

  useEffect(() => {
    void hydrate()
    void hydrateLocal()
  }, [hydrate, hydrateLocal])

  const members = useMemo(() => {
    const hidden = new Set(grid?.hiddenCameraIds ?? [])
    const byId = new Map(cameras.map((c) => [c.id, c]))
    return (grid?.cameraIds ?? []).filter((id) => !hidden.has(id) && byId.has(id)).map((id) => ({ id, name: byId.get(id)?.name ?? String(id) }))
  }, [grid?.cameraIds, grid?.hiddenCameraIds, cameras])
  const ids = useMemo(() => members.map((m) => m.id), [members])

  // The draft is seeded once per grid and orientation, after the store hydrates.
  const [state, setState] = useState<SizeDraft | null>(null)
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seedKey = grid ? `${grid.id}:${orientation}` : null
  if (grid && seedKey !== seededFor) {
    setSeededFor(seedKey)
    setState(openDraft(resolveTileSizes(grid.options, orientation)))
  }

  const [box, setBox] = useState({ w: 0, h: 0 })
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    setBox((b) => (b.w === width && b.h === height ? b : { w: width, h: height }))
  }, [])

  const draft = state?.draft ?? {}
  const maxFactor = maxFactorFor(ids.length, box.w, box.h)
  const wall = useMemo(() => packCustomWall(ids, {}, draft, box.w, box.h), [ids, draft, box.w, box.h])
  const offsetX = (box.w - wall.wallW) / 2
  const offsetY = (box.h - wall.wallH) / 2

  const change = useCallback((deviceId: number, factor: number) => {
    setState((s) => (s ? setFactor(s, deviceId, factor) : s))
  }, [])

  const settle = (action: 'done' | 'cancel'): void => {
    if (state) {
      const { write } = settleDraft(state, action)
      if (write !== null) setGridOptions(gridId, { tileSizes: withTileSizes(grid?.options, orientation, write) })
      // The sizes are drawn only on a Custom wall: Done switches this orientation to it (Reset all, back to Auto).
      if (action === 'done') {
        const layout = layoutAfterDone(currentLayout, state.draft)
        if (layout !== null) setGridLayout(gridId, layout, orientation)
      }
    }
    router.back()
  }

  const canCopy = grid !== undefined && Object.keys(copyTileSizes(grid.options, other, ids)).length > 0

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScreenHeader title={t('v2.gridSizes.title')} subtitle={t('v2.gridSizes.editing', { orientation: t(orientation === 'landscape' ? 'v2.gridSizes.landscape' : 'v2.gridSizes.portrait') })} onBack={() => settle('cancel')} />
      <View style={styles.preview} onLayout={onLayout}>
        {ids.length === 0 ? (
          <EmptyState title={t('v2.gridSizes.empty')} />
        ) : (
          wall.placements.map((p) => (
            <SizeEditorTile
              key={p.deviceId}
              deviceId={p.deviceId}
              name={members.find((m) => m.id === p.deviceId)?.name ?? String(p.deviceId)}
              x={offsetX + p.x}
              y={offsetY + p.y}
              w={p.w}
              h={p.h}
              factor={draft[String(p.deviceId)] ?? 1}
              maxFactor={maxFactor}
              onChange={change}
            />
          ))
        )}
      </View>
      {canCopy ? (
        <View style={styles.copyRow}>
          <Button
            kind="secondary"
            label={t(other === 'landscape' ? 'v2.gridSizes.copyFromLandscape' : 'v2.gridSizes.copyFromPortrait')}
            onPress={() => state && grid && setState(replaceDraft(state, copyTileSizes(grid.options, other, ids)))}
          />
        </View>
      ) : null}
      <View style={[styles.bar, { borderTopColor: colors.border }]}>
        <Button kind="secondary" label={t('v2.gridSizes.resetAll')} disabled={Object.keys(draft).length === 0} onPress={() => state && setState(resetAll(state))} />
        <View style={styles.spacer} />
        <Button kind="secondary" label={t('v2.gridSizes.cancel')} onPress={() => settle('cancel')} />
        <Button label={t('v2.gridSizes.done')} disabled={state === null || !(isDirty(state) || layoutAfterDone(currentLayout, state.draft) !== null)} onPress={() => settle('done')} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  preview: { flex: 1, margin: SPACING.lg },
  copyRow: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md, alignItems: 'flex-start' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  spacer: { flex: 1 },
})
