/**
 * GridViewScreen — immersive live multi-camera wall for a saved grid, OR for an
 * ON-THE-FLY (ad-hoc) grid built from a device-id list.
 *
 * AD-HOC MODE (`gridId === null` + `adhocCameraIds`): the camera switcher's
 * multiselect opens `/grid/adhoc?devices=1,2,3` — a TRANSIENT grid that never
 * touches the grid store. The grid object lives in local component state and
 * every store write (quality / layout / highlight / audio) is redirected
 * through the SAME pure reducers onto that local copy, so the whole control
 * bar works identically; on exit the state simply unmounts (nothing to clean
 * up, nothing appears in the grids list). The builder ("edit") and share
 * actions are hidden — there is no persisted grid to edit or snapshot.
 *
 * No screen header: the grid is a full-bleed surface and the wall's own chrome
 * is the overlaid, auto-hiding `GridControlBar` (back, pause, mute, quality,
 * layout, highlight, active-only, fullscreen, position, edit); the grid's name
 * is not drawn on it. Camera management (reorder / hide /
 * remove) lives entirely in the builder ("edit") — there is no separate reorder
 * mode.
 *
 * On a tablet-class surface the wall is additionally hosted BY the timeline —
 * the theater's, scoped to this grid's cameras (`GridWallTimeline`). The page's
 * own band of per-camera lanes was deleted on 2026-09-02; a phone still has no
 * timeline here at all, and its tree is unchanged.
 *
 * Every platform renders the shared server embed (one WebView, N peers, decodes H265).
 *
 * SIZING — the wall is seeded deterministically from `Dimensions` minus the
 * safe-area insets (no header now), then refined by `onLayout`, so it's never
 * blank on first paint.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Platform,
  ActivityIndicator,
  StatusBar as RNStatusBar,
} from 'react-native'
import { useViewportSize } from '../hooks/use-viewport-size.js'
import { orientationOf, resolveSpans, withSpans } from '../grid/wall-spans.js'
import {
  beginSpanEdit,
  canCustomiseWall,
  committedSpans,
  isSpanEditDirty,
  pageLayoutOf,
  pageSpansOf,
  resetSpanEdit,
  shownLayoutOf,
  resizeInEdit,
  spanFromMessage,
  type SpanEdit,
} from '../grid/wall-span-edit.js'
import { MOTION_KEY } from '../grid/wall-grids.js'
import { useWallSpansStore } from '../store/wall-spans-store.js'
import { SpanEditBar } from '../components/grid/SpanEditBar.js'
import { useTranslation } from 'react-i18next'
import { Stack, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useShellImmersive } from '../apps/use-shell.js'
import { useBottomNavInset } from '../navigation/bottom-nav-inset.js'
import { homeBarHeight, homeBarVariant } from '../navigation/bar-kind.js'
import { useShellRailShown } from '../apps/use-shell.js'
import { StatusBar } from 'expo-status-bar'
import * as ScreenOrientation from 'expo-screen-orientation'
import { ChevronLeft } from '../lib/icons.js'
import { GlassButton } from '../components/ui/GlassButton.js'
import { HEADER_BUTTON_SIZE, HEADER_PADDING_TOP, HEADER_PADDING_X } from '../components/screen-header-metrics.js'
import { useTheme } from '../theme/theme-provider.js'
import { AUDIO_HIGHLIGHT_HOLD_SEC } from '../components/camera/audio-level.js'
import { wallMotionOn } from '../grid/grid-motion.js'
import { WALL_STATUS_BAR } from '../app/status-bar-options.js'
import { wallSeedBox, wallStatusBarHidden, wallBottomBarHidden, hideStatusBar } from '../grid/wall-bars.js'
import { resolveToolbarPlacement, type ToolbarPosition } from '../grid/grid-toolbar-placement.js'
import { useStreamFullscreen } from '../hooks/use-stream-fullscreen.js'
import { GridWallTimeline } from '../components/grid/GridWallTimeline.js'
import { resolveDetailLayoutMode } from '../screens/camera-detail/detail-layout.js'
import { computeWideDetailSizes } from '../screens/camera-detail/wide-detail-sizes.js'
import { useWallPanelStore } from '../store/wall-panel-store.js'
import { clampDrawerWidth, clampPanelHeight, clampPanelWidth, wallStackHeightFor } from '../grid/wall-panel-size.js'
import { drawerWidth } from '../components/camera/theater/landscape-drawer-geometry.js'
import { immersiveExitOrientation, type ImmersiveCause } from '../grid/wall-immersive.js'
import { useWallTabStatusBar } from '../grid/use-wall-tab-status-bar.js'
import { shouldRestorePortraitLock, useScreenMinSide } from '../hooks/use-responsive.js'
import { deviceIsTabletIdiom } from '../hooks/use-tablet-idiom.js'
import { GridLiveEmbed } from '../grid-embed/GridLiveEmbed.js'
import { GridControlBar } from '../components/grid/GridControlBar.js'
import { GridShareDialog } from '../components/grid/GridShareDialog.js'
import { useServer } from '../app/ServerProvider.js'
import { GridCellPanelOverlay } from '../components/grid/GridCellPanelOverlay.js'
import { resolveCellPanel, type GridCellPanel, type GridCellPanelKind } from '../grid/cell-controls.js'
import { GridTapDismiss } from '../components/grid/GridTapDismiss.js'
import { shouldInterceptGridTap, type GridPanelsOpen } from '../grid/panel-dismiss.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import {
  type OverlayLayer,
} from '../components/camera/overlay/overlay-config.js'
import { useCameraPrefsStore } from '../store/camera-prefs-store.js'
import { SPACING, RADIUS } from '../theme/tokens.js'
import {
  useGridStore,
  resolveGridOptions,
  withHighlightDefaults,
  setGridOptionsEntry,
  setGridHighlightEntry,
  type Grid,
  type GridOptions,
  type GridLayout,
  type GridHighlightSettings,
  findServerGrid,
} from '../store/grid-store.js'
import { useActiveServerId } from '../store/server-scope.js'
import { derivedGridLocalId } from '../grid/wall-grids.js'
import {
  EMPTY_GRID_LOCAL,
  resolveGridLayout,
  resolveGridQuality,
  resolveGridToolbar,
  resolveGridToolbarOffset,
  useGridLocalStore,
  withAllGridAudio,
  withGridAudioInitial,
  withGridLayout,
  withGridQuality,
  withGridToolbar,
  type GridLocal,
} from '../store/grid-local-store.js'
import type { StreamQuality } from '../store/settings-store.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { buildHighlightEmbedConfig, buildTileOverlayMap, type GridHighlightEmbedConfig } from '../grid-embed/embed-config.js'
import { useCameras, FEATURE, type CameraInfo } from '../data/use-cameras.js'
import {
  defaultHeldIds,
  heldTileIds,
  toggleTileTransport,
  toggleWallTransport,
} from '../live/battery-stream-gate.js'
import { useWallGateCameras } from '../live/use-wall-gate-cameras.js'
import { noteLiveOpen } from '../live/live-open-intent.js'
import { useSettings } from '../data/use-settings.js'
import { useScreenActive } from '../hooks/use-screen-active.js'
import { backToCameras } from '../navigation/back-to-cameras.js'
import { backFromAdhocGrid } from '../navigation/adhoc-back.js'
import { ShellBackButton } from '../shell/ShellBackButton.js'

interface GridViewScreenProps {
  /** Persisted grid id, or null for an ad-hoc or DERIVED (unpersisted) grid. */
  readonly gridId: string | null
  /** The members of an ad-hoc or derived grid (only read when `gridId` is null). */
  readonly adhocCameraIds?: readonly number[]
  /** Ad-hoc only: the camera the link came from — Back returns to it. */
  readonly originDeviceId?: number | null
  /**
   * A DERIVED grid of the Wall (`grid/wall-grids`: Motion, a zone, All…): the
   * same transient grid as the ad-hoc one, except that its device view (layout,
   * quality, sound, bar position) is stored under `auto:<key>` so it survives a
   * reopen. It never enters `grid-store`.
   */
  readonly derivedKey?: string
  /** The derived grid's title (its translated name). */
  readonly derivedTitle?: string
  /**
   * Hosted by the Wall TAB instead of a pushed route: the shell's header and
   * tab bar stay around the wall until `fullscreen` is on, and then the same
   * wall — still mounted, so no camera reconnects — owns the window. The bar's
   * Back leaves full screen.
   */
  readonly tab?: WallTabHosting
}

export interface WallTabHosting {
  readonly fullscreen: boolean
  readonly onToggleFullscreen: () => void
  /** Why the wall is full screen; absent = the operator's choice. A rotation-driven one never locks the app on exit. */
  readonly immersiveCause?: ImmersiveCause
  /** No full-screen button (rotation already owns it). */
  readonly fullscreenHidden?: boolean
  /** Saves the derived / ad-hoc grid on screen as an own grid; the bar shows the button only then. */
  readonly onSaveAsGrid?: (cameraIds: readonly number[]) => void
  /** The wall's tap-to-show bar opened or collapsed: the tab shows its grid picker with it. */
  readonly onChromeExpanded?: (expanded: boolean) => void
}

/** Local id stamped on the transient ad-hoc grid object (never persisted). */
const ADHOC_GRID_ID = 'adhoc'

export function GridViewScreen({
  gridId,
  adhocCameraIds,
  originDeviceId = null,
  derivedKey,
  derivedTitle,
  tab,
}: GridViewScreenProps) {
  // A pushed wall owns the whole window: the shell rail steps aside while it is mounted. A wall in the
  // Wall tab does so only in full screen.
  const immersive = tab === undefined || tab.fullscreen
  useShellImmersive(immersive)
  const bottomNavInset = useBottomNavInset()
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width: winW, height: winH } = useViewportSize()

  const grids = useGridStore((s) => s.grids)
  const hydrate = useGridStore((s) => s.hydrate)
  const hydrated = useGridStore((s) => s.hydrated)
  const setGridOptions = useGridStore((s) => s.setGridOptions)
  const setGridHighlight = useGridStore((s) => s.setGridHighlight)
  // A wall's LAYOUT, SOUND and TIER are device settings (`grid-local-store`):
  // they never travel with the account, so a tablet signed in as the same
  // user keeps its own.
  const hydrateGridLocal = useGridLocalStore((s) => s.hydrate)
  // The device view lives under the saved grid's id, or `auto:<key>` for a derived one.
  const localId = gridId ?? (derivedKey === undefined ? null : derivedGridLocalId(derivedKey))
  const storedLocal = useGridLocalStore((s) => (localId === null ? undefined : s.local.byId[localId]))
  const setGridAudioInitial = useGridLocalStore((s) => s.setGridAudioInitial)
  const setAllGridAudio = useGridLocalStore((s) => s.setAllGridAudio)
  const setGridQuality = useGridLocalStore((s) => s.setGridQuality)
  const setGridLayout = useGridLocalStore((s) => s.setGridLayout)
  const setGridToolbar = useGridLocalStore((s) => s.setGridToolbar)

  // `data === undefined` means the camera list has NOT been answered yet — by
  // the cold-launch cache OR by the hub. It is not the same as "there are no
  // cameras", and the difference is load-bearing below.
  const { data: cameras } = useCameras()
  const camerasKnown = cameras !== undefined
  const cameraList = cameras ?? []
  const { settings } = useSettings()
  const { server } = useServer()
  const serverUrl = server?.serverUrl ?? null
  const screenActive = useScreenActive()

  // Ad-hoc mode: the grid object lives in LOCAL state (never the store). Store
  // writes are redirected through the same pure reducers onto this copy below.
  const isAdhoc = gridId === null
  const [adhocGrid, setAdhocGrid] = useState<Grid>(() => ({
    id: ADHOC_GRID_ID,
    name: '',
    cameraIds: adhocCameraIds ?? [],
  }))

  // A grid of ANOTHER hub is "not found" here: its camera ids name that hub's
  // cameras, and this hub's camera with the same id is a different camera.
  const serverId = useActiveServerId()
  const grid = useMemo(
    () =>
      isAdhoc
        ? adhocCameraIds === undefined
          ? adhocGrid
          : { ...adhocGrid, cameraIds: adhocCameraIds }
        : findServerGrid(grids, gridId, serverId),
    [isAdhoc, adhocGrid, adhocCameraIds, grids, gridId, serverId],
  )
  // The ad-hoc wall's sound and tier: screen state, like the rest of it.
  const [adhocLocal, setAdhocLocal] = useState<GridLocal>(EMPTY_GRID_LOCAL)
  const gridLocal: GridLocal = localId === null ? adhocLocal : (storedLocal ?? EMPTY_GRID_LOCAL)

  // One dispatcher per store writer: persisted grids go through the zustand
  // store; the ad-hoc grid applies the SAME pure reducer to the local copy.
  const applyAdhocEdit = (reduce: (all: readonly Grid[]) => readonly Grid[]): void => {
    setAdhocGrid((prev) => reduce([prev])[0] ?? prev)
  }
  const updateGridOptions = (patch: GridOptions): void => {
    if (gridId === null) applyAdhocEdit((all) => setGridOptionsEntry(all, ADHOC_GRID_ID, patch))
    else setGridOptions(gridId, patch)
  }
  const updateGridHighlight = (highlight: GridHighlightSettings): void => {
    if (gridId === null) applyAdhocEdit((all) => setGridHighlightEntry(all, ADHOC_GRID_ID, highlight))
    else setGridHighlight(gridId, highlight)
  }
  const updateGridAudioInitial = (deviceId: number, on: boolean): void => {
    if (localId === null) setAdhocLocal((prev) => withGridAudioInitial(prev, deviceId, on))
    else setGridAudioInitial(localId, deviceId, on)
  }
  const updateAllGridAudio = (deviceIds: readonly number[], on: boolean): void => {
    if (localId === null) setAdhocLocal((prev) => withAllGridAudio(prev, deviceIds, on))
    else setAllGridAudio(localId, deviceIds, on)
  }
  const updateGridQuality = (quality: StreamQuality): void => {
    if (localId === null) setAdhocLocal((prev) => withGridQuality(prev, quality))
    else setGridQuality(localId, quality)
  }
  // The layout mode and the per-camera sizes are kept PER ORIENTATION (planning#1211).
  const orientation = orientationOf(winW, winH)
  const updateGridLayout = (layout: GridLayout): void => {
    if (localId === null) setAdhocLocal((prev) => withGridLayout(prev, layout, orientation))
    else setGridLayout(localId, layout, orientation)
  }
  // Picking a side from the bar's menu centres the bar on it; a drag also
  // names where along the side it was dropped.
  const updateGridToolbar = (position: ToolbarPosition, offset?: number): void => {
    if (localId === null) setAdhocLocal((prev) => withGridToolbar(prev, position, offset))
    else setGridToolbar(localId, position, offset)
  }

  // All grid display options are PER-GRID with built-in defaults — no global
  // grid settings — so the builder and the wall resolve identically. The layout
  // is this device's (`grid-local-store`).
  const wallLayout = resolveGridLayout(gridLocal, orientation)
  const options = useMemo(() => resolveGridOptions(grid?.options, wallLayout), [grid?.options, wallLayout])

  // The Custom wall's sizes (planning#1258): an own grid keeps them in its
  // options, a derived wall (Favourites, a zone) in the account's wall-spans
  // document under its key. Motion and an ad-hoc wall have none.
  const derivedSpansDoc = useWallSpansStore((s) => (derivedKey === undefined ? undefined : s.doc[derivedKey]))
  const setWallSpans = useWallSpansStore((s) => s.setSpans)
  const customisable = canCustomiseWall({ adhoc: gridId === null && derivedKey === undefined, motion: derivedKey === MOTION_KEY })
  const storedSpanDoc: unknown = gridId !== null ? grid?.options?.spans : derivedSpansDoc
  const storedSpans = useMemo(() => resolveSpans(storedSpanDoc, orientation), [storedSpanDoc, orientation])
  // The in-place editor: a DRAFT of the spans. Nothing is persisted until Done —
  // not the spans, and not the 'custom' layout — so Cancel (or leaving the screen)
  // leaves the wall as it was.
  const [spanEdit, setSpanEdit] = useState<SpanEdit | null>(null)
  // Whether the embed page can edit sizes in place (it names `setSpanEdit` in its
  // ready report). null = not reported yet. An older page cannot: the wall then
  // stays Auto and Custom is not offered.
  const [pageSpanEdit, setPageSpanEdit] = useState<boolean | null>(null)
  const quality = resolveGridQuality(gridLocal)
  const toolbarPosition = resolveGridToolbar(gridLocal)
  const toolbarOffset = resolveGridToolbarOffset(gridLocal)

  // Paused tiles — the one genuinely transient control. The bar's mass button
  // shows Play if ANY is paused (grid-wide or individual) → resumes all; else
  // pauses all. In-tile pause toggles one. Host owns the set so the embed
  // reflects it. Deliberately NOT persisted: a wall that reopens frozen looks
  // broken, and pausing is an action rather than a preference.
  const [pausedIds, setPausedIds] = useState<ReadonlySet<number>>(new Set())
  /**
   * Battery tiles the operator explicitly STARTED.
   *
   * A sleeping (or not yet known) battery camera's default on this wall is
   * stopped — opening a grid must never wake one; an awake one plays (`live/battery-stream-gate.ts`). That default cannot live in
   * `pausedIds`: seeding it there would make `anyPaused` true and flip the bar's
   * mass button to Play on a wall nobody paused. So the operator's
   * consent is its own set, and the two resolve through the shared gate.
   */
  const [startedIds, setStartedIds] = useState<ReadonlySet<number>>(new Set())
  /**
   * The wall's view switches — master border highlight, active-only filter and
   * the live bounding-box overlay — are PER-GRID SETTINGS, read straight off
   * the resolved options and written back through `updateGridOptions`.
   *
   * They used to be `useState` seeded from literals, which is why they "did not
   * persist": there was no write path at all, so every reopen re-seeded them
   * off. Anything the bar can change must land in the grid, or the grid is not
   * where the answer lives.
   */
  const activeOnly = options.activeOnly
  // This grid's copy of the single view's overlay document: ONE setting for every
  // camera on the wall, edited by the bar's Overlay menu.
  const gridOverlay = options.overlay
  const layers: readonly OverlayLayer[] = gridOverlay.layers
  /** Share-builder dialog visibility (bar's Share button). */
  const [shareOpen, setShareOpen] = useState(false)
  /**
   * The control bar's OPEN POPOVER — audio / quality / layout / highlight menu.
   *
   * It lived inside `FloatingControlBar` until a tap on the wall was asked to
   * close it: a component that cannot see the wall cannot be told the operator
   * tapped it. The page owns the three things it can have open, in one place
   * (`grid/panel-dismiss`), and every surface that dismisses calls the same
   * `dismissPanels` — the bar's own close, the cell card's backdrop, the share
   * modal's backdrop and the body layer below.
   */
  const [barPanelKey, setBarPanelKey] = useState<string | null>(null)
  // Combinable audio — the bar selector and the builder pre-selection point to
  // the SAME per-grid, device-local setting (`grid-local` audioOnIds): the
  // selector updates it at runtime, and it drives which cameras open with
  // audio on. No transient state.
  const storedAudioOnIds = gridLocal.audioOnIds
  const audioOnIds = useMemo(() => new Set(storedAudioOnIds ?? []), [storedAudioOnIds])
  const audioOnArray = useMemo(() => [...(storedAudioOnIds ?? [])], [storedAudioOnIds])
  // The wall's audio is the wall's: it never writes a camera's own remembered
  // choice (planning#1260).
  const toggleAudio = (id: number): void => {
    updateGridAudioInitial(id, !audioOnIds.has(id))
  }

  useEffect(() => {
    void hydrate()
    void hydrateGridLocal()
  }, [hydrate, hydrateGridLocal])

  // Immersive: allow free rotation while the grid is open. The StatusBar is
  // hidden for a full-bleed wall.
  //
  // On leave we restore the portrait lock ONLY on a phone. `lockAsync` is
  // APP-WIDE, and this cleanup used to run unconditionally: closing a grid on a
  // tablet held in landscape rotated the whole app to portrait, so the screen
  // underneath — usually the camera theater, since the adhoc grid is opened FROM
  // its timeline — saw portrait dimensions and correctly resolved to the stacked
  // layout. The operator saw the timeline drop under the picture "a volte", and
  // it stayed there: a detail screen still mounted never re-runs its own
  // `unlockAsync`. See `shouldRestorePortraitLock`.
  const screenMinSide = useScreenMinSide()
  // Hosted by the Wall tab: its tablet decision includes the device idiom (an iPad mini is 744 pt), planning#1356.
  const tabletIdiom = tab !== undefined && deviceIsTabletIdiom()
  const immersiveCause: ImmersiveCause = tab?.immersiveCause ?? 'user'
  const leavingRef = useRef(false)
  const immersiveRef = useRef(immersive)
  immersiveRef.current = immersive
  // Declared BEFORE the orientation effect: on unmount cleanups run in order, so the flag is set first.
  // The body resets the flag: a dev remount (StrictMode, Fast Refresh) runs this cleanup without leaving.
  useEffect(() => {
    leavingRef.current = false
    return () => {
      leavingRef.current = true
    }
  }, [])
  useEffect(() => {
    if (!immersive) return undefined
    void ScreenOrientation.unlockAsync()
    return () => {
      const exit = immersiveExitOrientation({
        cause: immersiveCause,
        leaving: leavingRef.current,
        stillImmersive: immersiveRef.current,
      })
      if (exit === 'none') return
      if (shouldRestorePortraitLock({ screenMinSide, isWeb: Platform.OS === 'web', tabletIdiom })) {
        void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
        return
      }
      void ScreenOrientation.unlockAsync()
    }
  }, [screenMinSide, immersive, immersiveCause, tabletIdiom])

  // The status bar is HIDDEN while the wall is the visible screen, on Android
  // and iOS alike (planning#797) — the expo component below states it for the
  // tree, this makes the native call so a bar a previous screen drew is gone
  // too. A hidden bar takes no room, so the wall's box does not subtract its
  // inset (`wall-bars`). The Android navigation bar is native and not touched.
  const statusBarHidden = immersive && wallStatusBarHidden({ screenActive })
  useEffect(() => {
    if (!statusBarHidden) return
    return hideStatusBar(RNStatusBar)
  }, [statusBarHidden])
  // iOS reads the bar from the top native-stack screen: a pushed wall states it on its own route (below), a wall
  // in the Wall tab on the viewer stack's route that holds the tabs (planning#1318).
  useWallTabStatusBar({ hostedByTab: tab !== undefined, hidden: statusBarHidden, mode })

  // Fullscreen where it works without native code: the web's Fullscreen API.
  // Elsewhere there is nothing to enter (the wall is already immersive), so the
  // bar draws no button — a control with one option is not rendered.
  const fullscreen = useStreamFullscreen()
  const fullscreenAction =
    tab !== undefined
      ? tab.fullscreenHidden
        ? undefined
        : { on: tab.fullscreen, onToggle: tab.onToggleFullscreen }
      : fullscreen.browserApi && fullscreen.offeredOnPlatform
        ? { on: fullscreen.fullscreen, onToggle: fullscreen.toggle }
        : undefined

  const memberCameras = useMemo<readonly CameraInfo[]>(() => {
    if (!grid) return []
    const byId = new Map(cameraList.map((c) => [c.id, c]))
    const resolved: CameraInfo[] = []
    for (const id of grid.cameraIds) {
      const cam = byId.get(id)
      if (cam) resolved.push(cam)
    }
    return resolved
  }, [grid, cameraList])

  const hiddenIds = useMemo(() => new Set(grid?.hiddenCameraIds ?? []), [grid?.hiddenCameraIds])
  const wallCameras = useMemo<readonly CameraInfo[]>(
    () => (hiddenIds.size === 0 ? memberCameras : memberCameras.filter((c) => !hiddenIds.has(c.id))),
    [memberCameras, hiddenIds],
  )

  /**
   * The per-camera INDICATORS the wall must draw — motion regions, the motion
   * pill, the audio meter, the occupancy chips, the stream read-out.
   *
   * The native wall reads each camera's prefs in the tile itself; the EMBED
   * cannot (it is a separate bundle behind a WebView), so the host resolves the
   * map here and pushes it. Only cameras that placed something appear
   * (`buildTileOverlayMap`), and only cameras on the wall are asked — a grid of
   * three does not carry the prefs of forty.
   *
   * Hydrated here as well as in the tiles: on a cold launch straight into a
   * wall the store is empty, and an empty store resolves to the DEFAULT overlay
   * — a wall that silently draws factory settings over configured cameras.
   */
  const hydratePrefs = useCameraPrefsStore((s) => s.hydrate)
  // Device-local: how big the wall's indicators are drawn on THIS screen.
  const overlaySize = useDeviceSettingsStore((s) => s.settings.overlaySize)
  useEffect(() => {
    void hydratePrefs()
  }, [hydratePrefs])
  const tileOverlays = useMemo(
    () =>
      buildTileOverlayMap(
        wallCameras.map((c) => ({
          deviceId: c.id,
          overlay: gridOverlay,
          // The app's name for the camera (local rename, else the hub's).
          name: c.name,
        })),
        overlaySize,
      ),
    [wallCameras, gridOverlay, overlaySize],
  )

  // PTZ: which wall cameras support it (drives the in-tile PTZ buttons).
  // A session the hub would refuse gets an EMPTY list, so neither the in-tile
  // disc nor the compact sheet's PTZ row is drawn — the same `actuate` gate
  // the single-camera theater applies, at the one place the wall computes it.
  const canActuate = useCanActuate()
  const ptzIds = useMemo(
    () =>
      canActuate
        ? wallCameras.filter((c) => c.features.includes(FEATURE.ptz)).map((c) => c.id)
        : [],
    [wallCameras, canActuate],
  )

  // ONE cell panel over the wall — PTZ, the camera's linked devices, its
  // view-options menu, or the compact list that offers them on a small cell.
  // A single union (kind + device in one value) rather than a boolean per
  // surface: "a panel is open" and "there is a camera to open it for" cannot
  // disagree, and only one thing is ever mounted (see GridCellPanelOverlay for
  // why that matters on an N-tile wall).
  const [openPanel, setOpenPanel] = useState<GridCellPanel | null>(null)
  const wallIds = useMemo(() => wallCameras.map((c) => c.id), [wallCameras])
  const wallNames = useMemo(() => new Map(wallCameras.map((c) => [c.id, c.name] as const)), [wallCameras])
  // A camera hidden / removed / filtered out from under an open panel closes it.
  const cellPanel = useMemo(() => resolveCellPanel(openPanel, wallIds), [openPanel, wallIds])
  const panelCamera = useMemo(
    () => (cellPanel ? (wallCameras.find((c) => c.id === cellPanel.deviceId) ?? null) : null),
    [wallCameras, cellPanel],
  )
  const openCellPanel = (kind: GridCellPanelKind, deviceId: number): void =>
    setOpenPanel({ kind, deviceId })

  // ONE answer to "is something open over this wall", and ONE dismiss. A fourth
  // panel adds a field here and is covered everywhere at once, instead of
  // arriving with an outside-tap rule that disagrees with the other three.
  const panelsOpen: GridPanelsOpen = {
    barPanel: barPanelKey,
    cellPanel: cellPanel !== null,
    share: shareOpen,
  }
  const dismissPanels = (): void => {
    setBarPanelKey(null)
    setOpenPanel(null)
    setShareOpen(false)
  }

  // Pause aggregation: any paused (grid or individual) → mass button shows Play
  // and resumes ALL; none paused → shows Pause and pauses ALL.
  const anyPaused = pausedIds.size > 0
  /** Every wall camera with its battery flag and latched sleep state — the
   *  gate's per-camera input (one batched request for the whole wall). */
  const gateCameras = useWallGateCameras(wallCameras, screenActive)
  /** Tiles held by default: sleeping or not-yet-known battery cameras. */
  const heldByDefaultIds = useMemo(() => defaultHeldIds(gateCameras), [gateCameras])
  /**
   * What the embedded wall boots paused, and is pushed on change.
   *
   * `pausedIds` is seeded into the injected config, so a tile in this list never
   * negotiates at all — which is the property that keeps a sleeping camera
   * asleep. The embed tile already draws a Play button while paused, so the
   * explicit start the operator has to make is the affordance that is already
   * there.
   */
  const wallPausedIds = useMemo(() => {
    if (screenActive) return pausedIds
    return new Set([...pausedIds, ...wallCameras.map((c) => c.id)])
  }, [screenActive, pausedIds, wallCameras])
  // Every tile on the wall plays; what is held is the battery / asleep gate's call.
  const embedPausedIds = useMemo(
    () => heldTileIds(gateCameras, { pausedIds: wallPausedIds, startedIds }),
    [gateCameras, wallPausedIds, startedIds],
  )
  const togglePauseTile = (id: number): void => {
    // ONE decision, taken in the gate: on a tile held by default (asleep or
    // not yet known) that has never run, this press means START (and wakes the
    // camera); everywhere else it is the ordinary pause/resume it always was.
    const next = toggleTileTransport({ pausedIds, startedIds }, id, heldByDefaultIds.has(id))
    setPausedIds(next.pausedIds)
    setStartedIds(next.startedIds)
  }
  const toggleMassPause = (): void => {
    // The SAME mass toggle the camera-detail wall's bar runs
    // (`toggleWallTransport`): one meaning of "pause all" for every wall.
    const next = toggleWallTransport({ pausedIds, startedIds }, wallIds, heldByDefaultIds)
    setPausedIds(next.pausedIds)
    setStartedIds(next.startedIds)
  }

  // Audio aggregation: any camera with audio on → master row mutes ALL; none on
  // → unmutes ALL visible cameras. Persisted via the per-grid, device-local audioOnIds set (grid-local).
  const anyAudioOn = audioOnIds.size > 0
  const toggleMassAudio = (): void => {
    const visibleIds = wallCameras.map((c) => c.id)
    updateAllGridAudio(anyAudioOn ? [] : visibleIds, !anyAudioOn)
  }

  // The wall is immersive: the status bar is hidden (above) and takes no room.
  // The bottom edge gives room back only where no bar sits there (see
  // `wallBottomBarHidden`).
  // The picture goes edge to edge (planning#1258): only the controls keep the side insets.
  const seedBox = useMemo(
    () =>
      wallSeedBox({
        width: winW,
        height: winH,
        insets: { top: insets.top, bottom: insets.bottom },
        hidden: { top: statusBarHidden, bottom: wallBottomBarHidden(Platform.OS) },
      }),
    [winW, winH, insets.top, insets.bottom, statusBarHidden],
  )

  /**
   * THE timeline — the theater's, scoped to this grid's cameras.
   *
   * Not a region beside the wall any more: the wall is its CHILD (the stream
   * slot), which is what keeps the wall's parent chain fixed across a rotation.
   * Two consequences, both deliberate:
   *
   *  - the clock button is back, but it HIDES rather than unmounts. Mounting
   *    the timeline around the wall would tear down every peer on it, so "off"
   *    is a state of the always-mounted host (`chromeHidden`) — the chrome
   *    stops drawing and stops reading, the wall takes the whole surface, and
   *    nothing is re-parented.
   *  - the shape is `resolveDetailLayoutMode`'s, not a second placement rule:
   *    a tablet in landscape gets the right rail, in portrait the stacked
   *    column. A PHONE gets no timeline at all, in either orientation, which is
   *    the same exclusion the deleted band's gate made.
   */
  // In the Wall tab the header and the tab bar take their share of the window until full screen.
  const railShown = useShellRailShown()
  const tabChromeHeight =
    immersive ? 0 : insets.top + homeBarHeight(homeBarVariant({ railShown })) + bottomNavInset
  const wallH = Math.max(0, winH - tabChromeHeight)
  const viewportInput = useMemo(
    () => ({
      width: winW,
      height: wallH,
      screenMinSide,
      isWeb: Platform.OS === 'web',
      fullscreen: false,
    }),
    [winW, wallH, screenMinSide],
  )
  const showTimeline = wallCameras.length > 0
  // The clock is drawn only for a page that names the timeline verbs: an older
  // embed build takes a drag as a no-op, and a control that does nothing is
  // worse than none. Held per mount, reset when the page reloads.
  const [pagePlayback, setPagePlayback] = useState(false)
  /**
   * The clock button's state — SESSION state, and OFF at open.
   *
   * Off is what this page did before the substitution (`useState(false)` on the
   * deleted band), and it is what the operator opens the page for: the wall.
   * Not persisted, for the same reason `pausedIds` is not — a wall that reopens
   * with a timeline nobody asked for is the surface deciding, and the button is
   * one tap away.
   *
   * It never unmounts anything. `showTimeline` above — the tablet gate — is
   * what decides whether `GridWallTimeline` is MOUNTED, and it answers a
   * viewport, so a tap cannot change it. This flag only tells the mounted host
   * whether to draw its chrome; the wall stays exactly where it is in the tree
   * across every toggle, which is what keeps its peers alive.
   */
  const [timelineOn, setTimelineOn] = useState(false)
  const timelineShape = resolveDetailLayoutMode(viewportInput)
  const wideSizes = useMemo(
    () => computeWideDetailSizes({ containerWidth: winW, viewportHeight: wallH }),
    [winW, wallH],
  )

  // The timeline panel's size (planning#1258): what the operator dragged on this
  // device for this layout mode, else the old defaults. `liveSize` follows the
  // finger; the store is written once, on release.
  const panelOpen = timelineOn && wallCameras.length > 0
  const storedPanel = useWallPanelStore((s) => s.sizes[timelineShape])
  const hydratePanel = useWallPanelStore((s) => s.hydrate)
  const setPanelSize = useWallPanelStore((s) => s.setSize)
  useEffect(() => {
    void hydratePanel()
  }, [hydratePanel])
  const [liveSize, setLiveSize] = useState<number | null>(null)
  const panelSize = liveSize ?? storedPanel
  const railWidth = timelineShape === 'wide' ? clampPanelWidth(panelSize ?? wideSizes.railWidth, winW) : wideSizes.railWidth
  const drawerW = timelineShape === 'fill' ? clampDrawerWidth(panelSize ?? drawerWidth(winW), winW) : undefined
  const wallStackHeight = wallStackHeightFor(timelineShape === 'stack' ? panelSize : undefined, seedBox.height)
  const resizePanel = useCallback(
    (size: number, final: boolean): void => {
      const next =
        timelineShape === 'fill'
          ? clampDrawerWidth(size, winW)
          : timelineShape === 'wide'
            ? clampPanelWidth(size, winW)
            : clampPanelHeight(size, seedBox.height)
      setLiveSize(final ? null : next)
      if (final) setPanelSize(timelineShape, next)
    },
    [timelineShape, winW, seedBox.height, setPanelSize],
  )
  // A wall that cannot be customised (Motion) or an embed page that cannot size
  // tiles in place shows a stored 'custom' as Auto, in the menu and on the wall.
  const shownLayout = shownLayoutOf(options.layout, customisable, pageSpanEdit)
  const drawnLayout: GridLayout = spanEdit !== null ? 'custom' : shownLayout
  const editOrientation = spanEdit?.orientation ?? orientation
  const pageLayout = pageLayoutOf(drawnLayout, wallCameras.length, editOrientation)
  const wallIdsKey = wallCameras.map((c) => c.id).join(',')
  const pageSpans = useMemo(
    () => pageSpansOf(drawnLayout, spanEdit, storedSpans, wallCameras.map((c) => c.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawnLayout, spanEdit, storedSpans, wallIdsKey],
  )

  // Where the toolbar sits: `auto` from the window (landscape → left rail,
  // portrait → bottom bar) or the side and spot the operator dragged it to.
  // It overlays the wall and ignores the safe area, so the only inputs are the
  // window and the stored pick.
  const toolbarPlacement = useMemo(
    () => resolveToolbarPlacement({ position: toolbarPosition, offset: toolbarOffset, width: winW, height: winH }),
    [toolbarPosition, toolbarOffset, winW, winH],
  )

  // Persisted per-grid highlight triggers (defaults filled) — edited live from
  // the bar's runtime menu; writes go through the store so they survive
  // close/reopen (the same object the builder used to edit).
  const highlightSettings = useMemo(() => withHighlightDefaults(grid?.highlight), [grid?.highlight])

  // Highlight config for the embed: per-grid triggers + the bar's master toggle.
  // Memoized so the embed only re-injects when something actually changes.
  const highlightConfig = useMemo<GridHighlightEmbedConfig>(
    () => buildHighlightEmbedConfig(highlightSettings, settings.highlight, {
      audioHoldSec: AUDIO_HIGHLIGHT_HOLD_SEC,
      detectionHoldSec: settings.grid.detectionHoldSec,
      motionHoldSec: settings.grid.motionHoldSec,
    }),
    [highlightSettings, settings.highlight, settings.grid.motionHoldSec, settings.grid.detectionHoldSec],
  )

  // Ad-hoc and derived grids have no builder to edit — the action is hidden entirely.
  const goEdit = gridId !== null ? (): void => router.push(`/grid/${gridId}/edit`) : undefined
  // Sizing happens ON the wall. Choosing Custom (or "Edit layout") starts it;
  // the draft is what the embed draws, Done stores it (the spans AND the Custom
  // layout), Cancel drops it.
  const startSpanEdit = (): void => {
    setSpanEdit(beginSpanEdit(orientation, storedSpans))
  }
  const finishSpanEdit = (): void => {
    if (spanEdit === null) return
    const spans = committedSpans(spanEdit, wallCameras.map((c) => c.id))
    if (options.layout !== 'custom') updateGridLayout('custom')
    if (gridId !== null) updateGridOptions({ spans: withSpans(grid?.options?.spans, spanEdit.orientation, spans) })
    else if (derivedKey !== undefined) setWallSpans(derivedKey, spanEdit.orientation, spans)
    setSpanEdit(null)
  }
  const cancelSpanEdit = (): void => {
    setSpanEdit(null)
  }
  const resizeTile = (deviceId: number, cw: number, ch: number): void => {
    const span = spanFromMessage(cw, ch)
    if (span === null) return
    setSpanEdit((s) => (s === null ? s : resizeInEdit(s, deviceId, span)))
  }
  const goBack = (): void =>
    isAdhoc ? backFromAdhocGrid(router, originDeviceId) : backToCameras(router)
  // In the Wall tab Back only leaves full screen; outside it the tab bar is the way out.
  const barBack: (() => void) | undefined =
    tab === undefined ? goBack : tab.fullscreen ? tab.onToggleFullscreen : undefined
  const title = derivedKey !== undefined
    ? (derivedTitle ?? t('v2.gridView.adhocTitle'))
    : isAdhoc
    ? t('v2.gridView.adhocTitle')
    : (grid?.name ?? t('v2.gridView.fallbackTitle'))

  // Grid not found (deleted, or never hydrated yet).
  if (hydrated && !grid) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        {tab === undefined ? <BackChip onPress={goBack} /> : null}
        <View style={styles.center}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 15 }}>{t('v2.gridView.notFound')}</Text>
        </View>
      </View>
    )
  }

  const controlBar = (
    <GridControlBar
      onBack={barBack}
      onEdit={goEdit}
      onSaveAs={
        isAdhoc && tab?.onSaveAsGrid !== undefined
          ? () => tab.onSaveAsGrid?.(grid?.cameraIds ?? [])
          : undefined
      }
      anyPaused={anyPaused}
      onTogglePause={toggleMassPause}
      cameras={wallCameras}
      audioOnIds={audioOnIds}
      onToggleAudio={toggleAudio}
      anyAudioOn={anyAudioOn}
      onToggleMassAudio={toggleMassAudio}
      quality={quality}
      onSelectQuality={updateGridQuality}
      layout={shownLayout}
      onSelectLayout={updateGridLayout}
      onEditSpans={customisable && pageSpanEdit === true ? startSpanEdit : undefined}
      overlay={gridOverlay}
      onChangeOverlay={(next) => updateGridOptions({ overlay: next, layers: next.layers })}
      deviceInfo={options.deviceInfo}
      onChangeDeviceInfo={(deviceInfo) => updateGridOptions({ deviceInfo })}
      highlightSettings={highlightSettings}
      onSetHighlightSettings={(patch) => updateGridHighlight({ ...highlightSettings, ...patch })}
      activeOnly={activeOnly}
      onToggleActiveOnly={() => updateGridOptions({ activeOnly: !activeOnly })}
      onShare={serverUrl !== null && !isAdhoc ? () => setShareOpen(true) : undefined}
      // No button at all on a phone: there is no timeline here to show.
      timelineOn={showTimeline && pagePlayback ? timelineOn : undefined}
      onToggleTimeline={showTimeline && pagePlayback ? () => setTimelineOn((v) => !v) : undefined}
      fullscreen={fullscreenAction}
      toolbarPosition={toolbarPosition}
      onSelectToolbarPosition={updateGridToolbar}
      placement={toolbarPlacement}
      onMoveToolbar={updateGridToolbar}
      onExpandedChange={tab?.onChromeExpanded}
      panelKey={barPanelKey}
      onPanelKey={setBarPanelKey}
    />
  )

  /**
   * The bar, over the layer that swallows a tap on the wall while anything is
   * open. Order matters and is the mechanism, not a detail: the layer is a
   * sibling ABOVE the picture and BELOW the bar, so the dismissing tap never
   * reaches a tile (it does not "also act"), and the popover stays hittable.
   * With nothing open the layer is not rendered, so the wall's own gestures —
   * tile press, long-press, pinch, the cell controls — are untouched.
   */
  const chrome = (
    <>
      <GridTapDismiss
        active={shouldInterceptGridTap(panelsOpen)}
        onDismiss={dismissPanels}
        accessibilityLabel={t('v2.cameraDetail.close')}
      />
      {/* Edge to edge, the bar keeps clear of the notch and the home indicator. */}
      <View pointerEvents="box-none" style={[styles.barLayer, immersive ? safeBarInsets(insets) : null]}>
        {spanEdit === null ? (
          controlBar
        ) : (
          <SpanEditBar
            orientation={spanEdit.orientation}
            dirty={isSpanEditDirty(spanEdit)}
            canReset={Object.keys(spanEdit.draft).length > 0}
            onReset={() => setSpanEdit((s) => (s === null ? s : resetSpanEdit(s)))}
            onCancel={cancelSpanEdit}
            onDone={finishSpanEdit}
            top={immersive ? insets.top : 0}
          />
        )}
      </View>
    </>
  )

  // The wall: the embed fits itself to the box that is actually LEFT — whether
  // that box is the whole screen or what the timeline's rail / column does not
  // take.
  const wall = (
    <View style={styles.content}>
      {memberCameras.length === 0 && !camerasKnown && (grid?.cameraIds.length ?? 0) > 0 ? (
        /* The grid names cameras and we do not yet have a camera list to
           resolve them against. Saying "this grid is empty, add cameras" here
           is a claim we cannot support — and it is what a cold launch showed,
           on a grid that was full, until the list arrived and the whole
           subtree was swapped for the player. Wait instead. */
        <View style={[styles.center, { paddingTop: insets.top }]}>
          {tab === undefined ? <BackChip onPress={goBack} /> : null}
          <ActivityIndicator color={colors.foregroundMuted} />
        </View>
      ) : memberCameras.length === 0 ? (
        <View style={[styles.center, { paddingTop: insets.top }]}>
          {tab === undefined ? <BackChip onPress={goBack} /> : null}
          <Text style={{ color: colors.foregroundMuted, fontSize: 15 }}>{t('v2.gridView.emptyGrid')}</Text>
          <Pressable
            onPress={goEdit}
            style={({ pressed }) => ({
              marginTop: SPACING.md,
              paddingVertical: SPACING.md,
              paddingHorizontal: SPACING.xl,
              borderRadius: RADIUS.md,
              backgroundColor: pressed ? colors.surfaceHover : colors.primary,
            })}
          >
            <Text style={{ color: colors.primaryForeground, fontSize: 15, fontWeight: '600' }}>
              {t('v2.gridView.addCameras')}
            </Text>
          </Pressable>
        </View>
      ) : wallCameras.length === 0 ? (
        <View style={[styles.center, { paddingTop: insets.top }]}>
          {tab === undefined ? <BackChip onPress={goBack} /> : null}
          <Text style={{ color: colors.foregroundMuted, fontSize: 15, textAlign: 'center' }}>
            {t('v2.gridView.allHidden')}
          </Text>
          {chrome}
        </View>
      ) : (
        <>
          <GridLiveEmbed
            devices={wallCameras.map((c) => c.id)}
            quality={quality}
            layout={pageLayout}
            spans={pageSpans}
            spanEdit={spanEdit !== null}
            onTileResize={resizeTile}
            showName={options.showName}
            audioOnIds={audioOnArray}
            pausedIds={embedPausedIds}
            onPlaybackSupported={setPagePlayback}
            onSpanEditSupported={setPageSpanEdit}
            highlight={highlightConfig}
            activeOnly={activeOnly}
            // The tile paints the changed-pixel regions and the detection
            // boxes (`GRID_PAINTED_LAYERS`); the menu offers no other chip.
            showBoxes={layers.includes('objects')}
            showMotion={wallMotionOn(layers)}
            // The grid's overlay document, one copy for every tile: the same
            // elements at the same positions, each fed by its own camera.
            overlays={tileOverlays}
            deviceInfo={options.deviceInfo}
            ptzIds={ptzIds}
            onTileOpen={(id) => {
              noteLiveOpen(id, 'grid')
              router.replace(`/camera/${id}`)
            }}
            onAudioToggle={toggleAudio}
            onPauseToggle={togglePauseTile}
            onPtzOpen={(id) => openCellPanel('ptz', id)}
            // Linked devices / view-options menu / the compact list — the
            // tile asks, the host mounts one of ITS panels (the embed has no
            // access to the app's components).
            onCellPanelOpen={openCellPanel}
          />
          {chrome}
        </>
      )}
    </View>
  )

  const wallSurface = {
    // ui-check-ok: video wall — live pictures sit on black in both themes
    backgroundColor: '#000',
    paddingBottom: immersive ? 0 : bottomNavInset,
  }

  return (
    <View ref={fullscreen.ref} style={[styles.fill, wallSurface]}>
      {/* iOS decides through the screen's view controller, Android through the component. */}
      {tab === undefined ? <Stack.Screen options={WALL_STATUS_BAR} /> : null}
      {immersive ? <StatusBar hidden style="light" /> : null}
      {/* THE timeline, scoped to this grid's cameras — and the wall inside it.
          The wall is its child rather than its sibling because the timeline
          hosts the picture in every layout (`stream-slot.ts`), which is what
          keeps a rotation from re-parenting and renegotiating the session.
          Without a timeline (a phone, in either orientation) the tree is
          exactly what it was. */}
      {showTimeline ? (
        <GridWallTimeline
          deviceIds={wallIds}
          cameraNames={wallNames}
          wall={wall}
          title={title}
          onBack={goBack}
          layoutMode={timelineShape}
          railWidth={railWidth}
          drawerPanelWidth={drawerW}
          wallStackHeight={wallStackHeight}
          resize={{ size: drawerW ?? (timelineShape === 'wide' ? railWidth : seedBox.height - wallStackHeight), onResize: resizePanel }}
          chromeHidden={!timelineOn}
          // The control bar over the wall already owns Back on this page — the
          // same reason the wide theater hides it, arrived at from the other
          // side: there, the app sidebar navigates.
          hideBack
        />
      ) : (
        wall
      )}

      {/* The ONE cell panel over the wall — PTZ, the camera's linked devices,
          its view-options menu, or the compact list. Every body is a component
          the single-camera view already owns; nothing is mounted until a tile
          asks (an N-tile wall must not carry N menus). */}
      <GridCellPanelOverlay
        panel={cellPanel}
        cameraName={panelCamera?.name ?? ''}
        hasPtz={panelCamera !== null && ptzIds.includes(panelCamera.id)}
        onSelect={(kind) => {
          if (cellPanel) openCellPanel(kind, cellPanel.deviceId)
        }}
        onClose={dismissPanels}
      />

      {/* Share-builder dialog — mints a scoped view token and copies the
          standalone frozen-view link (seeded from the grid's persisted settings). */}
      <GridShareDialog grid={shareOpen && grid ? grid : null} local={gridLocal} onClose={dismissPanels} />
    </View>
  )
}

/** The back button of the non-wall states (no bar there): the shell's ‹ chevron, floating over the page. */
function BackChip({ onPress }: { readonly onPress: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + HEADER_PADDING_TOP, left: HEADER_PADDING_X }}
    >
      <ShellBackButton onPress={onPress} />
    </View>
  )
}

/** The bar's layer, inset by the sides a screen drawn edge to edge shares with the system. */
function safeBarInsets(insets: { readonly left: number; readonly right: number; readonly bottom: number }) {
  return { left: insets.left, right: insets.right, bottom: insets.bottom }
}

const styles = StyleSheet.create({
  barLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  fill: { flex: 1 },
  content: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING['2xl'],
  },
})
