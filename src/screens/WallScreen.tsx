/**
 * WallScreen — the Wall tab (planning#1199): today's grid wall with a picker on
 * top.
 *
 * The picker is the shell's header: the grid's name and count in a pill that
 * opens the shared selector — Favourites and Motion, the locations, then
 * the operator's grids (`grid/wall-grids`, `grid/wall-picker`). Under it is
 * `GridViewScreen`, the wall that existed before, hosted by the tab: its bar,
 * overlay and timeline are unchanged. Full screen hides the header and the tab
 * the picker stays one tap away there as a pill over the wall.
 *
 * What the tab opens on: `?grid=<key>`, else the last grid selected on this
 * device and hub, else Favourites if any, else Motion, else the first own grid. Until the hub
 * has answered the screen shows skeletons — an unanswered read is never drawn
 * as empty.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import type { ViewInstance } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Activity, ChevronDown, Heart, LayoutGrid, Plus, Video } from '../lib/icons.js'
import { CatalogIcon } from '../components/CatalogIcon.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { Selector, type SelectorIconRenderer } from '../components/ui/selector/index.js'
import type { AnchorRect } from '../components/ui/dropdown-placement.js'
import { hubPageUrl } from './account/sign-in/use-passkey-enrolment.js'
import { useServer } from '../app/ServerProvider.js'
import { useShellHeader } from '../shell/use-shell-header.js'
import { useBottomNavInset } from '../navigation/bottom-nav-inset.js'
import { useCameras } from '../data/use-cameras.js'
import { useCameraAreas } from '../data/use-camera-areas.js'
import { saveWallGridAs } from '../grid/wall-save-as-grid.js'
import { MOTION_WINDOW_TICK_MS, stabilizeMotionMembers } from '../grid/wall-motion-members.js'
import { useMotionRecency } from '../data/use-motion-recency.js'
import { useUserScope } from '../hooks/use-user-scope.js'
import { useViewportSize } from '../hooks/use-viewport-size.js'
import { useScreenMinSide } from '../hooks/use-responsive.js'
import { deviceIsTabletIdiom } from '../hooks/use-tablet-idiom.js'
import { wallIsImmersive, wallRotationImmersive, type ImmersiveCause } from '../grid/wall-immersive.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useCameraFavouritesStore } from '../store/camera-favourites-store.js'
import { gridsForServer, useGridStore } from '../store/grid-store.js'
import { useActiveServerId } from '../store/server-scope.js'
import { useWallLastGridStore } from '../store/wall-last-grid-store.js'
import {
  buildWallGrids,
  findWallGrid,
  resolveWallSelection,
  type WallGrid,
} from '../grid/wall-grids.js'
import {
  NEW_GRID_VALUE,
  PICKER_ICON,
  wallGridLabel,
  wallPickerGroups,
  type WallPickerLabels,
} from '../grid/wall-picker.js'
import { GridViewScreen } from './GridViewScreen.js'

/** How long the Motion grid waits for the hub's first answer before the tab settles without it. */
const MOTION_SETTLE_MS = 3000
const PICKER_MIN_WIDTH = 280
const PICKER_ICON_SIZE = 18

export function WallScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const navInset = useBottomNavInset()
  const { width, height } = useViewportSize()
  const screenMinSide = useScreenMinSide()
  const { server } = useServer()
  const { isAdmin } = useUserScope()
  const params = useLocalSearchParams<{ grid?: string }>()
  const gridParam = typeof params.grid === 'string' && params.grid.length > 0 ? params.grid : null

  const serverId = useActiveServerId()
  const { data: cameras } = useCameras()
  const areasQuery = useCameraAreas()
  const favouriteIds = useCameraFavouritesStore((s) => s.ids)
  const hydrateFavourites = useCameraFavouritesStore((s) => s.hydrate)
  const allGrids = useGridStore((s) => s.grids)
  const gridsHydrated = useGridStore((s) => s.hydrated)
  const hydrateGrids = useGridStore((s) => s.hydrate)
  const createGrid = useGridStore((s) => s.createGrid)
  const setGridCameras = useGridStore((s) => s.setGridCameras)
  const lastKey = useWallLastGridStore((s) => s.key)
  const lastHydrated = useWallLastGridStore((s) => s.hydrated)
  const hydrateLast = useWallLastGridStore((s) => s.hydrate)
  const rememberGrid = useWallLastGridStore((s) => s.remember)

  useEffect(() => {
    void hydrateFavourites()
    void hydrateGrids()
    void hydrateLast()
  }, [hydrateFavourites, hydrateGrids, hydrateLast])

  const camerasKnown = cameras !== undefined
  const cameraList = useMemo(() => cameras ?? [], [cameras])
  const allIds = useMemo(() => cameraList.map((c) => c.id), [cameraList])
  const motionRecency = useMotionRecency(allIds, true)
  const [motionWaited, setMotionWaited] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setMotionWaited(true), MOTION_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [])

  // The clock the Motion window is read against: a camera leaves the Motion
  // wall when its last motion ages out, so the wall re-reads the time.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MOTION_WINDOW_TICK_MS)
    return () => clearInterval(timer)
  }, [])

  // The Motion members are every camera that moved within the window, kept
  // across motion updates: a newcomer is appended, nothing on screen is reordered.
  const motionMembersRef = useRef<readonly number[]>([])
  const motionMembers = useMemo(
    () => stabilizeMotionMembers(motionMembersRef.current, motionRecency, new Set(allIds), now),
    [motionRecency, allIds, now],
  )
  // The ref is the memory of the last committed set; it is written after the
  // commit, never during render, so a discarded or replayed render cannot
  // change what Motion remembers. It advances whichever grid is shown.
  useEffect(() => {
    motionMembersRef.current = motionMembers
  }, [motionMembers])

  const ownGrids = useMemo(() => gridsForServer(allGrids, serverId), [allGrids, serverId])
  const set = useMemo(
    () =>
      buildWallGrids({
        cameras: cameraList,
        areas: areasQuery.data,
        favouriteIds,
        motionMembers,
        ownGrids,
      }),
    [cameraList, areasQuery.data, favouriteIds, motionMembers, ownGrids],
  )

  // What the tab is waiting for before it may decide: the camera list and the
  // stores; the area tree when the wanted grid is a zone; the first motion
  // answer when the wanted grid is Motion, or when nothing is remembered and
  // Favourites is empty (Motion is next in line).
  const wanted = gridParam ?? lastKey
  const areasSettled = areasQuery.data !== undefined || areasQuery.isError
  const favouritesFilled = (findWallGrid(set, 'fav')?.cameraIds.length ?? 0) > 0
  const motionPending =
    !motionWaited &&
    motionRecency.size === 0 &&
    (wanted === 'motion' || (wanted === null && !favouritesFilled))
  const pending =
    !camerasKnown ||
    !gridsHydrated ||
    !lastHydrated ||
    (wanted !== null && wanted.startsWith('a:') && !areasSettled) ||
    motionPending
  const selectedKey = pending ? null : resolveWallSelection(set, wanted)
  const selected = findWallGrid(set, selectedKey)

  // The first-open choice is made once; after that the last grid used wins.
  useEffect(() => {
    if (selectedKey !== null && lastKey === null && gridParam === null) rememberGrid(selectedKey)
  }, [selectedKey, lastKey, gridParam, rememberGrid])

  const [fullscreenChosen, setFullscreen] = useState(false)
  // A phone in landscape is full screen on its own (same decision as the camera view); the
  // header, tab bar and grid picker then live on the wall's tap-to-show overlay. A tablet is
  // full screen only on the operator's toggle, which stays offered and enters AND exits.
  const viewport = { width, height, screenMinSide, isWeb: Platform.OS === 'web', tabletIdiom: deviceIsTabletIdiom() }
  const fullscreen = wallIsImmersive({ ...viewport, fullscreen: fullscreenChosen })
  const landscapeFull = wallRotationImmersive(viewport)
  const [chromeShown, setChromeShown] = useState(true)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const headerAnchor = useRef<ViewInstance>(null)
  const floatAnchor = useRef<ViewInstance>(null)

  const labels: WallPickerLabels = useMemo(
    () => ({
      favourites: t('v2.wall.favourites'),
      favouritesHint: t('v2.wall.favouritesHint'),
      motion: t('v2.wall.motion'),
      locations: t('v2.wall.locations'),
      myGrids: t('v2.wall.myGrids'),
      newGrid: t('v2.wall.newGrid'),
    }),
    [t],
  )
  const canCreate = serverId !== null
  const groups = useMemo(() => wallPickerGroups(set, labels, canCreate), [set, labels, canCreate])

  const openPicker = (from: React.RefObject<ViewInstance | null>): void => {
    from.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, width: w, height: h })
      setPickerOpen(true)
    })
  }
  // "Save as grid": the derived grid on screen becomes the operator's own, the
  // tab moves to it, and the builder opens so it can be renamed.
  const saveAsGrid = (cameraIds: readonly number[]): void => {
    if (serverId === null) return
    const saved = saveWallGridAs({
      name: title ?? '',
      defaultName: t('v2.grids.defaultName'),
      serverId,
      cameraIds,
      createGrid,
      setGridCameras,
    })
    rememberGrid(saved.key)
    router.setParams({ grid: saved.key })
    router.push(`/grid/${saved.id}/edit`)
  }

  const pick = (value: string): void => {
    if (value === NEW_GRID_VALUE) {
      if (serverId === null) return
      const id = createGrid('', t('v2.grids.defaultName'), serverId)
      router.push(`/grid/${id}/edit`)
      return
    }
    rememberGrid(value)
    router.setParams({ grid: value })
  }

  const title = selected === null ? null : wallGridLabel(selected, labels)
  const count = selected?.cameraIds.length ?? 0
  const caption = title === null ? undefined : `${title} · ${count}`
  const SelectedIcon = selected?.kind === 'favourites' ? Heart : selected?.kind === 'motion' ? Activity : LayoutGrid

  // The header: the picker pill (there is nothing to pick on an empty hub).
  useShellHeader(
    {
      title: '',
      leftActions:
        caption === undefined
          ? []
          : [
              {
                id: 'wall-picker',
                icon: SelectedIcon,
                label: t('v2.wall.pickGrid'),
                caption,
                appearance: 'pill',
                anchorRef: headerAnchor,
                onPress: () => openPicker(headerAnchor),
                testID: 'wall-picker',
              },
            ],
    },
    !fullscreen,
  )

  const renderIcon: SelectorIconRenderer = (iconId, color) => {
    if (iconId === PICKER_ICON.favourites) return <Heart size={PICKER_ICON_SIZE} color={color} />
    if (iconId === PICKER_ICON.motion) return <Activity size={PICKER_ICON_SIZE} color={color} />
    if (iconId === PICKER_ICON.grid) return <LayoutGrid size={PICKER_ICON_SIZE} color={color} />
    if (iconId === PICKER_ICON.newGrid) return <Plus size={PICKER_ICON_SIZE} color={color} />
    return <CatalogIcon iconKey={iconId} size={PICKER_ICON_SIZE} color={color} />
  }

  const picker = (
    <Selector
      kind="single"
      trigger="none"
      label={t('v2.wall.pickGrid')}
      groups={groups}
      value={selectedKey}
      onChange={pick}
      open={pickerOpen}
      onOpenChange={setPickerOpen}
      anchor={anchor}
      renderOptionIcon={renderIcon}
      minWidth={PICKER_MIN_WIDTH}
      estimatedHeight={420}
      testID="wall-picker-selector"
    />
  )

  if (pending) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.background, paddingBottom: navInset }]}>
        <WallSkeleton />
      </View>
    )
  }

  if (set.entries.length === 0 || selected === null) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background, paddingBottom: navInset }]}>
        <Video size={40} color={colors.foregroundSubtle} />
        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{t('v2.wall.emptyTitle')}</Text>
        <Text style={[styles.emptyBody, { color: colors.foregroundMuted }]}>
          {t(isAdmin ? 'v2.wall.emptyBodyAdmin' : 'v2.cameras.emptyOutOfScope')}
        </Text>
        {isAdmin && server !== null ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void Linking.openURL(hubPageUrl(server.serverUrl, '/'))}
            style={[styles.emptyAction, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.emptyActionText, { color: colors.primaryForeground }]}>{t('v2.wall.openAdmin')}</Text>
          </Pressable>
        ) : null}
      </View>
    )
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      {/* A saved grid with no camera still gets its own empty state ("Add cameras"), not the favourites one. */}
      {selected.cameraIds.length === 0 && selected.grid === null ? (
        <View style={[styles.fill, styles.center, { paddingBottom: navInset }]}>
          <Heart size={40} color={colors.foregroundSubtle} />
          <Text style={[styles.emptyBody, { color: colors.foregroundMuted }]}>{t('v2.wall.favouritesEmpty')}</Text>
        </View>
      ) : (
        <WallGridView
          // A new grid is a new wall: its tiles are another set of peers.
          key={selected.key}
          entry={selected}
          title={title ?? ''}
          fullscreen={fullscreen}
          // Rotation owns the landscape state: toggling there must not stick after rotating back.
          onToggleFullscreen={() => (landscapeFull ? undefined : setFullscreen((v) => !v))}
          immersiveCause={fullscreenChosen ? 'user' : 'rotation'}
          fullscreenHidden={landscapeFull}
          onChromeExpanded={setChromeShown}
          onSaveAsGrid={saveAsGrid}
        />
      )}
      {fullscreen && (chromeShown || pickerOpen) ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.floatPicker,
            { top: insets.top + SPACING.sm, left: Math.max(insets.left, SPACING.md) },
          ]}
        >
          <Pressable
            ref={floatAnchor}
            collapsable={false}
            accessibilityRole="button"
            accessibilityLabel={t('v2.wall.pickGrid')}
            onPress={() => openPicker(floatAnchor)}
            style={[styles.pill, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <SelectedIcon size={PICKER_ICON_SIZE} color={colors.foregroundMuted} />
            <Text style={[styles.pillText, { color: colors.foreground }]} numberOfLines={1}>
              {caption}
            </Text>
            <ChevronDown size={PICKER_ICON_SIZE} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      ) : null}
      {picker}
    </View>
  )
}

interface WallGridViewProps {
  readonly entry: WallGrid
  readonly title: string
  readonly fullscreen: boolean
  readonly onToggleFullscreen: () => void
  readonly immersiveCause: ImmersiveCause
  readonly fullscreenHidden: boolean
  readonly onSaveAsGrid: (cameraIds: readonly number[]) => void
  readonly onChromeExpanded: (expanded: boolean) => void
}

/** The wall of one picker entry: a saved grid as itself, anything else as a derived grid. */
function WallGridView({ entry, title, fullscreen, onToggleFullscreen, immersiveCause, fullscreenHidden, onSaveAsGrid, onChromeExpanded }: WallGridViewProps): React.JSX.Element {
  const tab = { fullscreen, onToggleFullscreen, immersiveCause, fullscreenHidden, onSaveAsGrid, onChromeExpanded }
  if (entry.grid !== null) return <GridViewScreen gridId={entry.grid.id} tab={tab} />
  return (
    <GridViewScreen
      gridId={null}
      adhocCameraIds={entry.cameraIds}
      derivedKey={entry.key}
      derivedTitle={title}
      tab={tab}
    />
  )
}

/** Tiles in the wall's own shape while the hub has not answered. */
function WallSkeleton(): React.JSX.Element {
  return (
    <View style={styles.skeleton} testID="wall-skeleton">
      {Array.from({ length: 6 }, (_, i) => (
        <SkeletonBox key={i} style={styles.skeletonTile} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: SPACING['2xl'], gap: SPACING.md },
  emptyTitle: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  emptyBody: { fontSize: TYPOGRAPHY.size.md, textAlign: 'center' },
  emptyAction: { paddingVertical: SPACING.md, paddingHorizontal: SPACING.xl, borderRadius: RADIUS.md },
  emptyActionText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  floatPicker: { position: 'absolute' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  pillText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, maxWidth: 220 },
  skeleton: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, padding: SPACING.xs },
  skeletonTile: { width: '49%', height: 160, borderRadius: RADIUS.md },
})
