/**
 * CameraDetailScreen — single-camera detail view (V1 "theater" layout).
 *
 * Below the status bar (top safe-area inset): a stream block (`LiveView` / a
 * frozen poster, with the tile-style `StreamOverlayControls`; the embed draws
 * every indicator and box over the picture) over `TheaterTimeline` (fills remaining height; owns the
 * back arrow + the devices/detections toggles + the snapshot button). The stream
 * box defaults to 16:9 and grows up to 50% of the page (the timeline shrinks)
 * via BOTH the bottom drag handle AND the pinch progress — pinching out enlarges
 * the box continuously on the UI thread. The video supports the V1-ported
 * progressive pinch-to-zoom + clamped pan (`useStreamZoom`). A single stage
 * `GestureDetector` owns: single-tap (show/hide controls), double-tap (fill the
 * player from the whole picture, back to the whole picture otherwise), pinch +
 * pan (zoom), and a one-finger downward swipe (hand the session
 * to system PiP, then back to the camera list — disabled while zoomed) — the
 * controls overlay is `box-none` so it never steals those touches. The video
 * fills the screen in manual fullscreen OR natural landscape.
 *
 * ## Nothing floats over this screen any more (2026-08-01)
 *
 * PTZ, the linked devices, the camera switcher, the quality picker and the
 * view-options menu were `FloatingPanel`s; storage and the event store were
 * `<Modal>`s. All seven are now PANELS OF THE TIMELINE, owning its body under
 * the toolbar — see `TimelineBodyPanel`. Their state went with them, which is
 * the point: this screen no longer holds an `activePanel` union that the
 * timeline's toolbar chips were derived from, so "which panel is open" and "is
 * there a panel" cannot disagree, and no surface has to be handed a
 * `topOffset` computed from the animated video-box height.
 *
 * What stays here is what the SCREEN owns and the panels merely edit: the
 * device, the stream tier, and the overlays drawn on the video. Those travel
 * into the timeline as named bindings.
 *
 * Single-session fullscreen tradeoff: RN cannot reparent a mounted native video
 * view into a `Modal` without remounting it (recreating the stream surface). To
 * guarantee ONE WebRTC session we keep the same `<LiveView>` element mounted in
 * place and only restyle its container to fill the window — no Modal, no second
 * session — then lock landscape + hide the status bar.
 *
 * ## The picture is a WALL as soon as the view has two cameras (2026-09-02)
 *
 * The invariant above — one `<LiveView>`, mounted once, restyled and never
 * re-parented — is a rule about FULLSCREEN and it still holds there. It is no
 * longer a rule about the whole screen.
 *
 * The workspace used to draw its wall UNDER the picture, keeping the route
 * camera in its own native player so that no interaction could cost the session
 * a renegotiation. The operator overruled that: "Non possiamo usare la grid con
 * l'aggiunta? Non fa niente se riconnette". So when
 * `shouldShowWorkspaceGrid` is true the stream slot holds `WorkspaceStage` —
 * ONE wall containing every camera on screen, the route camera first and
 * biggest — and `<LiveView>` is not mounted at all. Going from one camera to
 * two, and from two back to one, each cost one renegotiation. Everything else
 * about the no-remount guarantee is intact: adding a THIRD camera pushes
 * `setDevices` at the page and remounts nothing (`WorkspaceGrid.tsx`).
 *
 * ## The wall is on the PHONE too, in both of its shapes (2026-09-02)
 *
 * `fill` (a phone in landscape) BUILDS a view: confirming a multi-selection in
 * the timeline's camera selector writes the workspace and the wall replaces the
 * picture, with no navigation — the selector lives in the compact edge drawer
 * there, which floats over the picture, so nothing the operator is touching
 * moves. `stack` (portrait) keeps `router.push('/grid/adhoc')` for that same
 * confirm, because in portrait the selector is hosted INSIDE the timeline body
 * and building a view would make the surface being used disappear
 * (`camera-selection.ts` carries the full argument).
 *
 * But portrait RENDERS a view that already exists: rotate a phone with the wall
 * up and the wall stays, drawn in the picture's box with the timeline below and
 * the timeline halved to give the wall its space (`wall-box.ts`). Removing the
 * last member is the close, exactly as on the tablet — there is no second close
 * affordance. And the rotation itself is a RESTYLE of one element rather than a
 * re-parent, so it costs no renegotiation: see `wallStage`.
 *
 * What that costs the controls is not left implicit. Everything on this screen
 * that acted on `liveRef` — the capture button, PiP, the swipe-to-PiP fling,
 * the stats overlay, the retry, the zoom gestures, the on-video control pills —
 * is part of the picture's stage and is simply NOT MOUNTED while the wall is
 * up; the timeline's transport reaches the wall instead, through
 * `gridPlaybackBus`. Three timeline controls are re-aimed rather than dropped:
 * the quality chip, the highlight border and the detection boxes state the
 * WALL, from the primary's documents (the only camera whose preferences this
 * screen owns). The zone filter is withheld — it is drawn on a picture that no
 * longer exists — and the per-camera menus for every cell, the primary
 * included, are reached from the cells themselves (`GridCellPanelOverlay`).
 *
 * The wall also carries the grid page's own control bar, docked under its
 * cells (`WorkspaceStage`): pause all, audio, quality, layout, highlight and
 * active-only over every camera on it. What the bar sets is session state of
 * the view (`workspace-wall-options.ts`) and wins over the primary's documents
 * for the rest of the view; the quality chip reads and writes that same value
 * while the wall is up, so the chip and the bar are one control.
 */
import type { LiveClipBytes } from '../live/live-capture-wait.js'
import type { ServedProfileReport } from '../recording/recording-messages.js'
import { resolveAutoProfileBadge } from '../components/camera/theater/auto-profile-badge.js'
import { useStreamDebugStore } from '../store/stream-debug-store.js'
import {
  assertionAfterPlayerChange,
  isSameSeed,
  playerHearing,
  shouldAssertClip,
  spentClip,
} from '../clips/clip-assert-on-player.js'
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useClipStage, type ClipStagePorts } from '../clips/use-clip-stage.js'
import { clipStartOnFrame } from '../clips/clip-on-frame.js'
import { noteClipOpenStep } from '../lib/clip-telemetry.js'
import { clipStageStep } from '../clips/clip-stage.js'
import { resolvePauseAuthority, shouldEndLiveCapture } from '../clips/clip-transport.js'
import { adoptClipList } from '../clips/clip-list-identity.js'
import { ClipStageView } from '../components/camera/clips/ClipStageView.js'
import type { Clip } from '../clips/clip-model.js'
import { scrubFramePainted } from '../recording/scrub-first-frame.js'
import {
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useViewportReadout } from '../hooks/use-viewport-size.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { GlassSurface } from '../components/ui/GlassSurface.js'
import { useConfirm, useNotice } from '../components/ui/confirm.js'
import type { LayoutChangeEvent, ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Stack, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { detailStatusBar } from '../app/status-bar-options.js'
import * as ScreenOrientation from 'expo-screen-orientation'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  runOnJS,
} from 'react-native-reanimated'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { usePictureZoomed } from '../live/use-picture-zoomed.js'
import { useSnapshotCapture } from '../hooks/use-snapshot-capture.js'
import { useStreamFullscreen } from '../hooks/use-stream-fullscreen.js'
import { useTheaterOrientation } from '../hooks/use-theater-orientation.js'
import {
  jogBaseFor,
  resolveInitialSeekAction,
  selectActiveEpoch,
  selectPlaybackStatus,
  selectScrubDirection,
  usePlaybackMachine,
  type PlaybackControlSink,
  type ScrubSource,
} from '@dominevo/ui-library/playback'
import { entrySeekStep, type EntrySeek } from '../recording/entry-seek.js'
import { evaluateDivergence } from '../recording/position-divergence.js'
import { log } from '../lib/logger.js'
import { noteStepCommand, stepLog, stepTracer, type StepKind } from '../lib/step-trace.js'
import { createJogSeekScope, jogTargetBy } from '../lib/jog-level.js'
import { useJogLevelStore } from '../store/jog-level-store.js'
import { inPipReturnWindow } from '../live/pip-return-clock.js'
import { noteGestureBegin } from '../lib/touch-census.js'
import { useCameraTouchCensus } from '../lib/use-camera-touch-census.js'
import { useSystemPip } from '../live/use-system-pip.js'
import { withTimelineHand } from '../live/timeline-hand.js'
import { useTimelineMeasure } from '../live/use-timeline-measure.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { shouldShowOverlayPlayPause } from './camera-detail/overlay-play-pause.js'
import {
  BACK_SWIPE_POINTERS,
  OVERLAY_SWIPE_POINTERS,
  shouldGoBackOnSwipe,
  shouldOpenOverlayOnSwipe,
  swipeRefusal,
} from './camera-detail/stream-swipes.js'
import { classifyViewportChange, type WindowSize } from './camera-detail/viewport-change.js'
import { backToCameras } from '../navigation/back-to-cameras.js'
import { useShellImmersive, useShellRailShown } from '../apps/use-shell.js'
import { TopInsetSpentContext, useScreenTopInset } from '../navigation/shell-top-inset.js'
import { useTheme } from '../theme/theme-provider.js'
import { LiveView, type LiveViewHandle } from '../live/LiveView.js'
import { ReadyViewBackdrop } from '../live/ready-view/ReadyViewBackdrop.js'
import { useReadyViewStage } from '../live/ready-view/use-ready-view-stage.js'
import { deviceInfoEmbedFor, sameReservedSlots, type OverlayBridge, type ReservedSlotsEmbed } from '../live/overlay-bridge.js'
import { singleViewOverlayFor } from '../grid-embed/embed-config.js'
import { useHostBattery } from '../data/use-host-battery.js'
import { useHostNetwork } from '../data/use-host-network.js'
import { useDateLocale } from '../lib/date-locale.js'
import { useLiveNotes } from '../live/use-live-notes.js'
import type { InitialClip, PlayerStatus } from '../live/live-view-types.js'
import {
  resolvePlayRecovery,
  resolveRecordedProfileForReconnect,
  shouldReassertRecordedOnReconnect,
} from '../live/reassert-recorded-on-reconnect.js'
import type { PipStartResult } from '../lib/pip-request.js'
import { captureFileExtension } from '../live/live-capture-protocol.js'
import { formatSelectionDuration } from '../lib/selection-duration.js'
import type { LiveCaptureFlow } from '../recording/record-control.js'
import { useStreamZoom } from '../live/use-stream-zoom.js'
import { dropLiveOpen, noteLiveOpen } from '../live/live-open-intent.js'
import { DOUBLE_TAP_MAX_DELAY_MS, DOUBLE_TAP_MAX_DISTANCE } from '../lib/zoom-touch-sequence.js'
import { zoomBoxHeight, type ZoomBoxParams } from './camera-detail/zoom-box.js'
import { useDeviceCapNames } from '../data/use-device-cap-names.js'
import { useExportSelection } from '../recording/use-export-selection.js'
import { talkErrorKey } from '../live/talk-notes.js'
import { useIntercom } from '../live/use-intercom.js'
import { StreamOverlayControls } from '../components/camera/StreamOverlayControls.js'
import { DriveOverlay } from '../components/camera/navigation/DriveOverlay.js'
import { PtzOverlay } from '../components/camera/ptz/PtzOverlay.js'
import { drawerWidth } from '../timeline/landscape-drawer-geometry.js'
import { OverlayDiscGroup, type OverlayDisc } from '../components/camera/OverlayDiscGroup.js'
import {
  resolveLivePaused,
  shouldMountLiveView,
  shouldDialLiveOnGoLive,
  type LiveStreamGateInput,
  isBatteryHold,
} from '../live/battery-stream-gate.js'
import { useStreamAspect } from '../live/stream-aspect.js'
import { useEventKindLabels } from '../data/use-event-kind-labels.js'
import { PlaybackOverlayDriver } from '../playback-overlay/PlaybackOverlayDriver.js'
import type { PresentedReport } from '../playback-overlay/playback-clock.js'
import { createPlaybackOverlayStore, usePlaybackSlice } from '../playback-overlay/playback-overlay-store.js'
import { resolvePlaybackGates } from '../playback-overlay/playback-overlay-source.js'
import { useSettingsStore } from '../store/settings-store.js'
import { matchesDetectionClass } from '../../shared/highlight-classes.js'
import { ZoneDrawOverlay } from '../components/camera/ZoneDrawOverlay.js'
import { highlightBorderEnabled, triggerDrawsBorder } from '../components/camera/overlay/highlight-border.js'
import { ConfiguredZonesOverlay } from '../components/camera/ConfiguredZonesOverlay.js'
import { ZoneActiveOverlay } from '../components/camera/ZoneActiveOverlay.js'
import { serializeAdhocDeviceIds } from '../grid/adhoc-devices.js'
import {
  TheaterTimeline,
  type TheaterTimelineHandle,
  type TimelineStreamFaultBinding,
} from '../components/camera/theater/TheaterTimeline.js'
import type { ZoneShape } from '../components/camera/theater/zone-filter.js'
import { computeWideDetailSizes } from './camera-detail/wide-detail-sizes.js'
import { BelowStreamArea } from './camera-detail/BelowStreamArea.js'
import { resolveReelInstant } from '../lib/ondemand-player.js'
import { carriedAtParam, viewedInstant } from '../lib/viewed-instant.js'
import { focusOnDemandCamera, openOnDemandPlayer } from '../store/ondemand-player-store.js'
import { WorkspaceStage } from './camera-detail/WorkspaceStage.js'
import { gateLiveHighlight, WALL_DEFAULT_QUALITY, type WorkspaceWallPrimary } from './camera-detail/workspace-wall-options.js'
import { shouldShowCameraShelf } from './camera-detail/camera-shelf.js'
import {
  resolvePortraitColumnSplit,
  wallBoxStyle,
} from './camera-detail/wall-box.js'
import {
  shouldShowWorkspaceGrid,
  workspaceOnScreenCameras,
} from './camera-detail/workspace-grid.js'
import { fanOutPlaybackToWall } from './camera-detail/workspace-playback.js'
import { createLeave, useCollapseWallOnBack } from './camera-detail/wall-back.js'
import { gridPlaybackBus } from '../live/playback-bus.js'
import {
  cameraSelectionModeFor,
  keepsPanelOpen,
  resolveCameraSelection,
} from './camera-detail/camera-selection.js'
import { selectRailExpanded, useShellRailStore } from '../store/shell-rail-store.js'
import { useWorkspaceStore } from '../store/workspace-store.js'
import { detailFrameTop } from './camera-detail/frame-top.js'
import { GridCellPanelOverlay } from '../components/grid/GridCellPanelOverlay.js'
import { useLastCameraStore } from '../store/last-camera-store.js'
import { resolveCellPanel, type GridCellPanel, type GridCellPanelKind } from '../grid/cell-controls.js'
import {
  isUsableMeasurement,
  resolveContainerWidth,
  stampRootLayout,
  type RootLayoutPass,
} from './camera-detail/container-width.js'
import {
  isUnexpectedPortraitStack,
  fullscreenToggleShown,
  resolveDetailLayoutMode,
  toolbarPlacementFor,
  type DetailLayoutMode,
} from './camera-detail/detail-layout.js'
import {
  DETAIL_LAYOUT_SCOPE,
  buildDetailLayoutTrace,
  detailLayoutTraceSignature,
} from './camera-detail/layout-trace.js'
import { useScreenMinSide } from '../hooks/use-responsive.js'
import { useSnapshot } from '../data/use-snapshot.js'
import { SnapshotImage } from '../components/snapshot/SnapshotImage.js'
import { useCameras, FEATURE } from '../data/use-cameras.js'
import { useEventHaptics } from '../data/use-event-haptics.js'
import {
  ArrowLeft, VideoOff, PowerOff, Maximize2, Minimize2, Moon } from '../lib/icons.js'
import { useBattery } from '../data/use-battery.js'

import { useSettings } from '../data/use-settings.js'
import { useMotionHighlight } from '../data/use-motion.js'
import { MOTION, timingTo, useReducedMotion } from '../theme/motion.js'
import {
  sideTimelineWidth,
  timelineShown,
  type TimelineDock,
} from '../timeline/timeline-dock.js'
import { timelineDockDisc } from '../components/camera/stream-control-items.js'
import { CameraStatusDot } from '../components/camera/CameraStatusDot.js'
import { useRunOnKeyChange } from '../hooks/use-run-on-key-change.js'
import { useDetections } from '../data/use-detections.js'
import { useAudioActive } from '../data/use-audio.js'
import { AUDIO_HIGHLIGHT_HOLD_SEC } from '../lib/audio-level.js'
import { useHeld } from '../data/use-held.js'
import { useCameraLocalStore } from '../store/camera-local-store.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useStopAtClipsEnd } from '../clips/use-stop-at-clips-end.js'
import { opensMuted } from '../lib/audio-on-open.js'
import { buildTileLabels } from '../grid-embed/tile-labels.js'
import type { OverlayPosition } from '../lib/overlay-position.js'
import { AudioMeterPicker } from '../components/camera/AudioMeterPicker.js'
import { placeOverlay } from '../lib/overlay-config.js'
import { useCameraViewOptions } from '../hooks/use-camera-view-options.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { buildHighlightEmbedConfig, type GridHighlightEmbedConfig } from '../grid-embed/embed-config.js'
import { isRemoteClamped, qualityToTargetForRoute } from '../live/quality-target.js'
import { useAutoByHub } from '../live/use-auto-by-hub.js'
import { useRouteChannel } from '../connection/use-route-channel.js'
import type { StreamQuality } from '../store/settings-store.js'
import { VIEWER_PLAYBACK_TELEMETRY } from '../recording/playback-telemetry.js'

interface CameraDetailScreenProps {
  readonly deviceId: number
  /** Open the camera ALREADY seeked to this recorded moment (epoch ms) — set
   *  by the `?at=` route param carried by "go to this moment" navigations. */
  readonly initialSeekMs?: number
  /** `initialSeekMs` came along from another camera: no recording there is drawn as the gap it is, never answered with live. */
  readonly seekIsCarried?: boolean
}

/**
 * The picture's health while there is no picture.
 *
 * With the wall up the cameras are cells inside the embed, which draws its own
 * connecting and error states per tile and offers its own retry. A fault slot
 * still fed by the unmounted player's last `playerStatus` would put a stale
 * red banner over a wall that is playing, with a retry button wired to a null
 * ref. The timeline keeps reducing the RECORDINGS and EVENTS faults, which are
 * about the scope and not about the picture.
 */
/** No view on screen: the camera panel's ticks start empty. */
const NO_VIEW_IDS: readonly number[] = []

const NO_PICTURE_FAULT: TimelineStreamFaultBinding = {
  failed: false,
  fetching: false,
  reason: null,
  onRetry: () => undefined,
}

/** What the last `live:lifecycle` surface line said, so the next render can
 *  tell whether anything the operator would notice actually moved. */
interface WallSurfaceTrace {
  readonly wall: boolean
  readonly mode: DetailLayoutMode
  readonly devices: readonly number[]
}

/** Why a surface line is being written, or `null` for "nothing moved".
 *  A closed union: a fourth reason has to be named to be logged. */
type WallSurfaceDirection = 'pictureToWall' | 'wallToPicture' | 'wallReshaped'

/**
 * Did the theater's surface change in a way worth a shipped line?
 *
 * Three yeses: the picture became a wall, the wall became a picture, and the
 * wall CHANGED SHAPE — a rotation between `fill`, `wide` and `stack` with the
 * wall up, which moves it into a different box and, in portrait, takes half the
 * timeline's height for it. A rotation with no wall is not one: `theater:layout`
 * already writes that decision, and duplicating it here would put two lines
 * about one event in a report that is read by hand.
 */
function wallTraceDirection(
  prev: WallSurfaceTrace | null,
  wall: boolean,
  mode: DetailLayoutMode,
): WallSurfaceDirection | null {
  if (prev === null || prev.wall !== wall) return wall ? 'pictureToWall' : 'wallToPicture'
  if (wall && prev.mode !== mode) return 'wallReshaped'
  return null
}

/**
 * The wall's disc group never auto-hides, so this callback is never called.
 *
 * A module constant rather than an inline arrow: `OverlayDiscGroup` holds it in
 * an effect's dependency list, and a fresh function every render would re-run
 * that effect on every playhead tick of the most re-rendered file in the repo.
 */
const NEVER_HIDE = (): void => undefined

/** Stream box max height as a fraction of the page (pinch-driven grow target). */
const MAX_HEIGHT_FRACTION = 0.5
/** Pinch scale at which the box reaches its max height (default→max over 1×→this). */
const HEIGHT_GROW_SCALE = 2.5

/** Resolve name + feature flags + status inputs from the authoritative camera list. */
function useCameraMeta(deviceId: number): {
  name: string
  features: readonly string[]
  online: boolean
  disabled: boolean
  known: boolean
} {
  const { t } = useTranslation()
  const { data: cameras = [] } = useCameras()
  const cam = cameras.find((c) => c.id === deviceId)
  return {
    name: cam?.name ?? t('v2.cameraDetail.fallbackName', { id: deviceId }),
    features: cam?.features ?? [],
    online: cam?.online ?? false,
    disabled: cam?.disabled ?? false,
    // `features: []` means BOTH "wired camera" and "the list has not answered
    // yet", and the battery gate must tell those apart — see
    // `battery-stream-gate.ts`. Everything else on this screen is happy to
    // treat an unanswered list as "no features".
    known: cam !== undefined,
  }
}

/** The wall and the controls that belong to IT — never the picture's. Exported
 *  so a spec can scope a query to this subtree: the drawer's toolbar carries a
 *  back button too, and a tree-wide query for one is green whether the wall has
 *  its own or not. */
export const WALL_STAGE_TEST_ID = 'wall-stage'

/** Stable empty list — a fresh literal would remint the stepping memos every
 *  render, on a screen that re-renders on every position report. */
const EMPTY_FRAME_CLIPS: readonly Clip[] = []

/** No safe-area padding for the page's stacks (the picture is not full-bleed). */
const NO_EMBED_INSETS = { top: 0, left: 0, right: 0, bottom: 0 } as const

export function CameraDetailScreen({ deviceId, initialSeekMs, seekIsCarried = false }: CameraDetailScreenProps) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const notice = useNotice()
  const router = useRouter()
  const { colors, mode } = useTheme()
  const insets = useSafeAreaInsets()
  // The viewport the whole screen lays out in — the safe-area FRAME on a
  // device, never `Dimensions` alone: on 2026-09-10 the latter reported
  // portrait for the rest of a session inside a landscape root, and every
  // consumer below inherited the lie. `hooks/viewport-size.ts` has the report.
  // The raw pair is kept only for the `theater:layout` line.
  const { viewport, readout: viewportReadout } = useViewportReadout()
  const { width: winWidth, height: winHeight } = viewport
  const { name, features, online, disabled, known: cameraKnown } = useCameraMeta(deviceId)
  useCameraTouchCensus(deviceId)

  const { settings, hydrated, setStreamDefault } = useSettings()
  /**
   * The LOOP switch, read from the one document that persists it.
   *
   * ON before hydration too, because `settings` starts at `DEFAULTS` — the
   * operator's default is the value a first frame already has, not one that
   * arrives a beat later and changes what the chip says.
   */
  const clipLoop = settings.stream.clipLoop
  const onToggleClipLoop = useCallback((): void => {
    // Writes the AUTHORITY it read, and nothing else. A second store for this
    // switch would be a knob that disagrees with the one acting on it.
    setStreamDefault('clipLoop', !clipLoop)
  }, [setStreamDefault, clipLoop])

  // The player is the WebView embed on every native platform, and it renders its
  // OWN highlight on the live edge (a host border is occluded by the WebView's
  // video layer). The host border below draws only over RECORDED playback, and
  // the host runs no detection / audio subscription of its own for the border.

  // PTZ MOVES the camera, so it is an `actuate`-grade surface: a session the
  // hub would refuse never sees the toolbar disc, and therefore never reaches
  // the pad behind it. Hidden, never greyed — a disabled d-pad advertises a
  // capability the session does not have and offers nothing to do about it.
  const canActuate = useCanActuate()
  const hasPtz = canActuate && features.includes(FEATURE.ptz)
  const hasBattery = features.includes(FEATURE.battery)
  // `network-link` is a cap, not a device feature: only the device's own
  // bindings say whether this camera has one (D12), and a query on a camera
  // without it is a warning per poll.
  const { data: capNames = [] } = useDeviceCapNames(deviceId, true)
  const hasNetworkLink = capNames.includes('network-link')
  // The robot camera's drive. `actuate`-grade like PTZ: a session the hub
  // would refuse never sees the controls icon.
  const hasNavigation = canActuate && capNames.includes('navigation')
  // The charge decides the name chip's dot — a sleeping camera wears the moon
  // the cameras page already wears, never the green "online" dot. The badges
  // themselves live in the toolbar (`toolbar-status-layout.ts`).
  const batteryQuery = useBattery(deviceId, hasBattery)
  const battery = batteryQuery.data ?? null
  const cameraSleeping = hasBattery && battery?.sleeping === true
  const hasTwoWayAudio = features.includes(FEATURE.twoWayAudio)
  const hasDoorbell = features.includes(FEATURE.doorbell)

  // Live stream tier. Seeded from the user's stream defaults (Settings), then
  // owned locally so the toolbar quality picker can switch it on the fly.
  // Changing `quality` recomputes `liveTarget` → `LiveView` (whose effect deps
  // include `target`) reconnects on the new tier.
  // Stream quality is PER-CAMERA and DEVICE-LOCAL: restored from camera-local
  // on open, persisted on change (no global default anymore), never carried
  // by a shared settings profile.
  const storedQuality = useCameraLocalStore((s) => s.local.byId[deviceId]?.quality)
  const setCameraQuality = useCameraLocalStore((s) => s.setCameraQuality)
  // This camera's remembered AUDIO choice, and whether camera-local has been
  // read off disk yet. Both are needed before the opening mute can be decided:
  // `last-selected` resolved against an unhydrated store would say "never
  // chosen" for every camera on every cold start.
  const storedAudioOn = useCameraLocalStore((s) => s.local.byId[deviceId]?.audioOn)
  const prefsHydrated = useCameraLocalStore((s) => s.hydrated)
  const hydrateCameraLocal = useCameraLocalStore((s) => s.hydrate)
  useEffect(() => {
    void hydrateCameraLocal()
  }, [hydrateCameraLocal])
  const setCameraAudioOn = useCameraLocalStore((s) => s.setCameraAudioOn)
  const [quality, setQuality] = useState<StreamQuality>(storedQuality ?? 'auto')
  const qualityApplied = useRef(false)
  // Same gate as the opening mute: apply once camera-local has been read off
  // disk. Without it a cold start marks the default `auto` applied against an
  // empty store and never re-reads the remembered High after hydration.
  useEffect(() => {
    if (!prefsHydrated || qualityApplied.current) return
    qualityApplied.current = true
    if (storedQuality !== undefined) setQuality(storedQuality)
  }, [prefsHydrated, storedQuality])
  // Off the LAN / loopback an `auto` preference is pinned to `low` — recorded
  // scrub/playback and the live edge share one target, so the clamp covers both
  // without a second path. An explicit High / Mid / Low is never clamped. The
  // chip keeps the PREFERENCE and says "(remote)" while the clamp applies.
  const routeChannel = useRouteChannel()
  // How often the person chose: the same quality again asks for it again.
  const [choices, setChoices] = useState(0)
  const targetChoice = `${quality}:${choices}`
  const autoByHub = useAutoByHub()
  const liveTarget = useMemo(
    () => qualityToTargetForRoute(quality, routeChannel, autoByHub),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new choice is a new object, which tells the player
    [quality, routeChannel, choices, autoByHub],
  )
  const onQualityChange = useCallback(
    (q: StreamQuality) => { setQuality(q); setChoices((n) => n + 1); setCameraQuality(deviceId, q) },
    [deviceId, setCameraQuality],
  )

  // Haptic feedback for key events on THIS camera while it's on screen (motion /
  // detection / recognized person). Self-gates on the master toggle + per-kind
  // config + foreground AppState + connection; no-ops on web and on old native
  // binaries (OTA-safe).
  //
  // The master toggle is FORCED OFF since 2026-09-13 and has no UI any more
  // (`HAPTICS_DEFAULTS`). The mechanism is deliberately left wired rather than
  // deleted — the operator asked for it off, not gone — so this call is a
  // no-op by configuration and not by an absent call site. Deleting it would
  // make bringing the feature back a re-implementation instead of a default.
  useEventHaptics([deviceId], true)

  // Per-camera highlight (detail view): a colored border on motion / audio /
  // detection per the camera's saved settings (priority detection>audio>motion,
  // each with a cooldown hold). The triggers themselves are the enablement —
  // there's no master toggle in the single view.
  // What this camera draws over its picture. One persisted document replacing
  // three lifetimes: `useState` toggles that died on navigation, a pref that
  // held only the meter's corner, and overlays with no switch at all.
  // ONE binding for the per-camera configuration — the SAME hook a grid cell's
  // view-options panel is driven by, so the menu the operator opens from a tile
  // and the one here edit the same document (and hydrate it the same way).
  const {
    overlay,
    setOverlay: onSetOverlay,
    highlight: cameraHighlight,
    setHighlight: onSetCameraHighlight,
  } = useCameraViewOptions(deviceId)

  // For the WebView player the embed computes + draws highlight itself (same
  // solution as the grid), so skip the native detection/audio subscriptions here.
  const detState = useDetections(deviceId, false)
  const detMatch =
    cameraHighlight.detection &&
    detState.boxes.some(
      (b) => matchesDetectionClass(cameraHighlight.detectionClasses, b.label),
    )
  const detActive = useHeld(detMatch, settings.grid.detectionHoldSec * 1000)
  const audioRaw = useAudioActive(deviceId, 'off', cameraHighlight.audioDb)
  const audioActive = useHeld(
    cameraHighlight.audio !== 'off' && audioRaw,
    AUDIO_HIGHLIGHT_HOLD_SEC * 1000,
  )
  // Picking a level lights the overlay immediately for 5s so the operator
  // sees the colour without waiting for live audio to cross the rung.
  const [audioPreviewUntil, setAudioPreviewUntil] = useState(0)
  const audioHighlightKey = `${cameraHighlight.audio}:${cameraHighlight.audioDb}`
  const skipAudioPreview = useRef(true)
  useEffect(() => {
    if (skipAudioPreview.current) {
      skipAudioPreview.current = false
      return
    }
    if (cameraHighlight.audio === 'off') {
      setAudioPreviewUntil(0)
      return
    }
    const until = Date.now() + AUDIO_HIGHLIGHT_HOLD_SEC * 1000
    setAudioPreviewUntil(until)
    const t = setTimeout(() => setAudioPreviewUntil(0), AUDIO_HIGHLIGHT_HOLD_SEC * 1000)
    return () => clearTimeout(t)
  }, [audioHighlightKey, cameraHighlight.audio])
  const audioPreview = audioPreviewUntil > Date.now()

  // Highlight config injected into the WebView embed (same shape as the grid).
  // `enabled` is DERIVED from the triggers (the border is on when any trigger
  // is): the embed draws its OWN border, so it needs the same answer the native
  // border View below uses; one derivation, both painters.
  const embedHighlight = useMemo<GridHighlightEmbedConfig>(
    () => buildHighlightEmbedConfig(cameraHighlight, settings.highlight, {
      audioHoldSec: AUDIO_HIGHLIGHT_HOLD_SEC,
      detectionHoldSec: settings.grid.detectionHoldSec,
      motionHoldSec: settings.grid.motionHoldSec,
    }),
    [cameraHighlight, settings.highlight, settings.grid.motionHoldSec, settings.grid.detectionHoldSec],
  )

  // LIVE pause. Deliberately NOT a plain `useState(false)`: mounting `LiveView`
  // IS starting the stream (there is no autoStart prop, by design), and on a
  // battery camera starting the stream wakes the firmware. So the initial value
  // is DERIVED by `resolveLivePaused` — `null` means "the operator has not
  // touched the transport yet" and the gate decides, after which their choice
  // wins outright. Deriving rather than latching is the point: the camera list
  // is empty on the first render of a cold start, and a latched `false` there
  // would dial a sleeping camera before we ever learned it runs on battery.
  const [pauseChoice, setPauseChoice] = useState<boolean | null>(null)
  // The camera's sleep state, decided ONCE from the first known (fresh) answer
  // and then latched: a camera that falls asleep while streaming must not flip
  // the gate to held (that would tear the stream down and re-dial in a loop),
  // and a stale cached "awake" must not auto-dial a camera that sleeps now.
  const liveSleeping =
    hasBattery && !batteryQuery.isStale ? (battery?.sleeping ?? null) : null
  const [latchedSleeping, setLatchedSleeping] = useState<boolean | null>(null)
  if (latchedSleeping === null && liveSleeping !== null) setLatchedSleeping(liveSleeping)
  const gateSleeping = latchedSleeping ?? liveSleeping
  const streamGate: LiveStreamGateInput = {
    operatorChoice: pauseChoice,
    cameraKnown,
    batteryPowered: hasBattery,
    sleeping: gateSleeping,
  }
  const paused = resolveLivePaused(streamGate)
  // The sink is memoized on `[]`, so goLive reads the hold through a ref —
  // remounting the live peer here is the sleeping-camera wake.
  // Known to be asleep and nobody pressed play: the press that opened this screen ends on the poster. An unanswered
  // status is not that: an awake camera still dials for it a moment later.
  const answeredByPoster = isBatteryHold(streamGate) && gateSleeping === true
  useEffect(() => {
    if (answeredByPoster) dropLiveOpen(deviceId)
  }, [answeredByPoster, deviceId])
  const liveHeldRef = useRef(paused)
  liveHeldRef.current = paused
  // LIVE connection lifecycle from the embed player, REASON included.
  // `connecting` until the first frame paints — the state that rings the
  // playback bar's play button while a stream is slow to start; `error` with a
  // reason on a hard failure, which rings the same button in the danger colour
  // and puts the retry control beside it. The player draws neither itself: the
  // screen's gesture layer (below) covers the whole picture, so a button drawn
  // there is visible and untouchable.
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>({ state: 'connecting' })
  /**
   * The clip already asserted to THIS player incarnation, and the player's own
   * state as a ref.
   *
   * Both live up here because `clipStagePorts` below is minted once, with `[]`
   * deps, and cannot close over state. The record has two senders — the tap
   * and the re-assert effect — and both reach the player through that one
   * port, so the port is where a send is recorded. It used to be written only
   * by the effect, which is why every tap produced two injections and a
   * Hikvision's single replay slot contended with itself.
   */
  const assertedClipRef = useRef<string | null>(null)
  const playerStateRef = useRef<string>(playerStatus.state)
  playerStateRef.current = playerStatus.state
  /** A page on the hub's live connection speaks here, and hears also without a picture: `playerHearing`. */
  const isOnMediaRef = useRef(false)
  isOnMediaRef.current = playerStatus.retry !== undefined
  const clipHearing = playerHearing(playerStatus)
  // Toggles the RESOLVED value, so the first press on a battery camera's hold
  // is an unambiguous "play" rather than a flip of a state that was never
  // false. Re-derived inside the updater from primitives, not closed over
  // `paused`: a dependency the compiler cannot prove stable costs the whole
  // component its memoization.
  //
  // No `useCallback`: the React Compiler memoizes this for us, and a manual
  // `useCallback` here cannot be preserved (it infers `setPauseChoice` as the
  // only dependency and refuses to optimize the WHOLE component over the
  // mismatch — 900 lines of screen, for one handler).
  const onTogglePause = (): void => {
    if (liveHeldRef.current) noteLiveOpen(deviceId, 'play')
    setPauseChoice((prev) =>
      !resolveLivePaused({
        operatorChoice: prev,
        cameraKnown,
        batteryPowered: hasBattery,
        sleeping: gateSleeping,
      }),
    )
  }
  // ── Recorded-playback transport state (advanced playback) ────────────────
  // `speed` = the selected play rate (never 0); `recPaused` = recorded pause
  // (server rate 0 — the feeder holds the exact frame; frame-step works).
  // LIVE pause keeps the old poster-pause behavior (teardown); RECORDED pause
  // is a real rate-0 pause on the same session.
  const [speed, setSpeed] = useState(1)
  const [recPaused, setRecPaused] = useState(false)

  // Unified WebRTC surface: ONE <LiveView> serves both live and recorded. The
  // playback MACHINE (`usePlaybackMachine`) is the SINGLE owner of the playhead +
  // live/playback mode for this camera instance. The embed reports position +
  // state INTO the machine (subordinate to `mode`); the timeline drives playback
  // OUT through `liveRef` via the sink. No tap-to-enter-VOD gate (a `seek` enters
  // recorded mode server-side); no duplicate playhead/mode useState.
  const liveRef = useRef<LiveViewHandle>(null)
  const [capturing, setCapturing] = useState(false)
  const [captureStartedAt, setCaptureStartedAt] = useState<number | null>(null)
  const [captureElapsedSec, setCaptureElapsedSec] = useState(0)
  const capturingRef = useRef(false)
  useEffect(() => {
    if (!capturing || captureStartedAt === null) {
      setCaptureElapsedSec(0)
      return
    }
    const tick = (): void => setCaptureElapsedSec(Math.floor((Date.now() - captureStartedAt) / 1000))
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [capturing, captureStartedAt])
  // Bumped on Go-Live to remount the player (fresh WebRTC session → live edge).
  const [liveReloadKey, setLiveReloadKey] = useState(0)

  // ── Initial seek (the `?at=` navigation) ──────────────────────────────────
  // The instant now travels INSIDE the embed config (`initialSeekMs`): a NEW
  // embed enters recorded on its own the moment its control channel opens — no
  // RN round-trip, no live-first flash. Two pieces of host state:
  //  • `pendingInitialSeek` — the deferred RN-bridge seek, kept as the FALLBACK
  //    for an OLD embed (deployed before the config field) that ignores it.
  //  • `embedInitialSeek` — the value still advertised to the embed config.
  //    Cleared once the seek settles, so a WebView reload (auto-retry) or the
  //    Go-Live remount can never re-seek to the stale deep-link instant.
  const pendingInitialSeek = useRef<number | null>(initialSeekMs ?? null)
  const [embedInitialSeek, setEmbedInitialSeek] = useState<number | undefined>(initialSeekMs)
  /** The moment the page was opened at, until the player shows it or says there is nothing there (`entry-seek.ts`). */
  const entryAtRef = useRef<EntrySeek | null>(initialSeekMs === undefined || seekIsCarried ? null : { deviceId, atMs: initialSeekMs })
  /**
   * The clip a freshly mounted player must open on, instead of live.
   *
   * Set when a clip is dispatched while no player is mounted — the normal case
   * on a held or sleeping camera, where the gate deliberately keeps the live
   * peer down. Without it the command went to `liveRef.current?.playClip` and
   * `?.` dropped it: measured on 3628 (battery, asleep), the chain reached
   * `open: port` with `hasPlayer: false` and stopped (2026-09-21).
   *
   * It also ARMS the mount (`shouldMountLiveView`), and mounting for a clip
   * wakes nothing: the bytes are a file the hub serves, and the page enters it
   * on its first channel without ever dialling live.
   */
  const [embedInitialClip, setEmbedInitialClip] = useState<InitialClip | undefined>(undefined)

  // The step trace's view of this screen (planning#1295): the camera the lines
  // are tagged with, and how many pointer seeks the machine has actually driven.
  const stepDeviceRef = useRef(deviceId)
  stepDeviceRef.current = deviceId
  const sinkSeekCountRef = useRef(0)
  // The press id of the ±jog whose `onSeek` is running right now (`jog-level.ts`).
  const [jogSeekScope] = useState(createJogSeekScope)
  const lastEmbedStateRef = useRef<string | null>(null)

  const connection = useConnection()
  const cameraPower = cameraKnown ? (hasBattery ? 'battery' : 'mains') : undefined
  // One `live:timeline` line per gesture (`live/timeline-gesture.ts`). It lives here and not in the player because going
  // live replaces the player. The sink names the gesture to the page right before the command that belongs to it.
  const timelineMeasure = useTimelineMeasure(
    { deviceId, target: liveTarget, power: cameraPower, getRoute: () => connection.controller.getRoute() },
    liveRef,
  )
  const namePlayerGesture = useCallback(
    (what: 'still' | 'play'): void => {
      const id = timelineMeasure.sent(what, liveRef.current !== null)
      if (id !== null) liveRef.current?.measureGesture(id)
    },
    [timelineMeasure],
  )
  const onPlayerStatus = useCallback(
    (status: PlayerStatus): void => {
      timelineMeasure.playerState(status.state)
      setPlayerStatus(status)
      // The page has the clip it was opened on: one built after it opens that clip for a new press only.
      if (status.retry !== undefined) setEmbedInitialClip(spentClip)
    },
    [setPlayerStatus, timelineMeasure],
  )

  const sink = useMemo<PlaybackControlSink>(
    () => ({
      scrubStart: (dragId) => {
        namePlayerGesture('still')
        liveRef.current?.scrubStart(dragId)
      },
      scrubTo: (epochMs, hint) =>
        liveRef.current?.scrubTo(epochMs, hint?.mode, hint?.velocityPxPerS),
      scrubCommit: (epochMs, dragId) => {
        namePlayerGesture('play')
        liveRef.current?.scrubCommit(epochMs, dragId)
      },
      seek: (epochMs) => {
        sinkSeekCountRef.current += 1
        noteStepCommand(stepDeviceRef.current, 'machine→liveRef.seek', {
          epochMs,
          hasPlayer: liveRef.current != null,
        })
        namePlayerGesture('play')
        // A seek that IS a ±jog press carries the press's id to the page.
        liveRef.current?.seek(epochMs, jogSeekScope.current())
      },
      // Return to live = REMOUNT the player (fresh WebView → fresh embed → a new
      // WebRTC session at the live edge, killing the old recorded feeder so its
      // stale position reports can't bounce the timeline back). `goLive()` on the
      // stale embed is a best-effort fast-path if it supports it.
      goLive: () => {
        dropLiveOpen(stepDeviceRef.current)
        // A held battery camera: the machine still snaps the timeline home
        // (GO_LIVE is dispatched before this sink runs). Driving the peer —
        // inject goLive, remount LiveView — would wake the firmware. Play
        // is the only wake (2026-08-23).
        const dials = shouldDialLiveOnGoLive(liveHeldRef.current)
        timelineMeasure.sent('live', dials && liveRef.current !== null)
        if (!dials) {
          pendingInitialSeek.current = null
          setEmbedInitialSeek(undefined)
          setRecPaused(false)
          setSpeed(1)
          return
        }
        liveRef.current?.goLive()
        setLiveReloadKey((k) => k + 1)
        // Fresh live session → recorded transport state resets.
        setRecPaused(false)
        setSpeed(1)
        // Go-Live is an explicit "stay live": drop any unsettled deep-link seek
        // so the remounted player's fresh config cannot re-enter recorded.
        pendingInitialSeek.current = null
        setEmbedInitialSeek(undefined)
      },
    }),
    [jogSeekScope, namePlayerGesture, timelineMeasure],
  )
  const playback = usePlaybackMachine(sink, undefined, VIEWER_PLAYBACK_TELEMETRY)

  // ── The clip surface (D570, revised) ──────────────────────────────────
  //
  // A clip that is a FILE is NOT a mode of the playback machine: 1.0.512 made
  // it one, and a mode that GO_LIVE could not leave removed the only brake on
  // `use-timeline-scrub`'s go-live echo — continuous haptics and a wedged app
  // on 3629. See `recording/__tests__/go-live-terminator.spec.ts`.
  //
  // The machine is therefore untouched while a clip plays, which is why there
  // is nothing to restore when it closes: nothing was taken. A sleeping
  // battery camera is still on its poster because the battery gate — not this
  // code — decides, and it never changed.
  // The clip plays in THIS screen's player (D575) — one message on the control
  // channel the seek and the scrub already use. Wrapped so the hook holds a
  // stable port and never the ref itself.
  // ONE object, minted once: the hook derives its seek callbacks from it, and
  // a fresh object per render would re-mint them per render and churn every
  // prop they reach.
  const clipStagePorts = useMemo<ClipStagePorts>(
    () => ({
      playClip: (
        clipId: string,
        provider: string,
        offsetMs: number,
        profile?: string,
        onlyIfMissing?: boolean,
        isLoop?: boolean,
      ): boolean => {
        // The second silent hop: `liveRef` is null whenever the player is not
        // mounted — a battery camera held, a screen still warming — and `?.`
        // dropped the command with nothing to read.
        const player = liveRef.current
        // A player that is still `connecting` has a ref and no channel: a
        // command sent into it is the same silent drop wearing a different
        // hat, which is why `shouldAssertClip` refuses that state too. The
        // ANSWER below must agree with that rule or the record would claim an
        // assertion that never landed.
        const canHear =
          isOnMediaRef.current || (playerStateRef.current !== 'connecting' && playerStateRef.current !== 'error')
        noteClipOpenStep('port', {
          clipId,
          provider,
          offsetMs,
          profile: profile ?? null,
          hasPlayer: player !== null,
          canHear,
        })
        if (player === null || !canHear) {
          // Nobody to speak to — the ordinary case on a held camera. Carry the
          // clip into the mount instead of dropping it: the gate reads this
          // and brings the page up straight into the file.
          dropLiveOpen(stepDeviceRef.current)
          setEmbedInitialClip({ clipId, provider, ...(profile === undefined ? {} : { profile }) })
          return false
        }
        // A page built again opens on the clip asked for last, never on the one before it. Over the hub's live
        // connection it always knows the clip, or it would take this side's making sure for a press.
        if (isOnMediaRef.current) {
          const seed: InitialClip = { clipId, provider, ...(profile === undefined ? {} : { profile }), isSpent: true }
          setEmbedInitialClip((before) => (isSameSeed(before, seed) ? before : seed))
        } else setEmbedInitialClip((seed) =>
          seed === undefined || (seed.clipId === clipId && seed.provider === provider && seed.profile === profile)
            ? seed
            : { clipId, provider, ...(profile === undefined ? {} : { profile }) },
        )
        player.playClip(clipId, provider, offsetMs, profile, onlyIfMissing, isLoop)
        return true
      },
      // Written by whoever SENT, which is the whole point: this record had one
      // writer and two senders, so the tap's send was never recorded and the
      // re-assert effect fired a second injection for every tap.
      noteAsserted: (stageClipId: string): void => {
        assertedClipRef.current = stageClipId
      },
      // The seek INSIDE the file: the same scrub family the timeline drives,
      // straight to the player and never through the machine — a clip leaves
      // the machine where it was (D570). The broker routes these to the clip
      // feeder on the file's own axis while a clip holds the pointer.
      scrubStart: (dragId: string): void => {
        liveRef.current?.scrubStart(dragId)
      },
      scrubTo: (positionMs: number): void => {
        liveRef.current?.scrubTo(positionMs)
      },
      scrubCommit: (positionMs: number, dragId: string | undefined): void => {
        liveRef.current?.scrubCommit(positionMs, dragId)
      },
    }),
    [],
  )
  // The hook is where the end of a file is KNOWN (the player's `ended`
  // report) and where `replay()` lives, so the loop is decided there — never
  // by a second watcher comparing a position with a duration.
  const clipStage = useClipStage(clipStagePorts, clipLoop)
  const { chooseRate: chooseClipRate } = clipStage
  // The clip list the timeline's body is showing, published by it. Kept here
  // only so the frame can STEP through it; never re-derived.
  const [frameClips, setFrameClips] = useState<readonly Clip[]>(EMPTY_FRAME_CLIPS)
  // A DERIVED array put in state is only safe if its identity means something.
  // The timeline republishes on every render whenever any dependency of
  // `derivedClips` churns, and adopting each of those blindly is a setState
  // loop that starved the JS thread on 3629. `adoptClipList` keeps the previous
  // reference when the list says the same thing, which is what React bails out
  // on. See `clips/clip-list-identity.ts`.
  const publishFrameClips = useCallback((next: readonly Clip[]): void => {
    setFrameClips((prev) => adoptClipList(prev, next))
  }, [])

  // Timeline warm-up (spec 2026-08-07 §4): tell the hub to pre-run
  // locate + read + demux around the playhead the timeline OPENS on, so the
  // FIRST drag's frame pays none of that chain (measured 531 ms p50 cold vs
  // 28 ms warm on the recordings spindle). Fire-and-forget and safe while
  // live; the embed silently no-ops until its session is up, hence the delay
  // and the retry. Server-side idle warm covers every LATER landing — this is
  // the one moment it cannot cover (no seek has happened yet).
  useEffect(() => {
    const timers = [3_000, 10_000].map((delayMs) =>
      setTimeout(() => liveRef.current?.timelineWarm(Date.now() - 30_000), delayMs),
    )
    return () => {
      for (const t of timers) clearTimeout(t)
    }
  }, [])

  // Recorded transport controls (advanced playback — server-side WebRTC feeder).
  const isRecorded = playback.state.mode !== 'live'
  // Held battery cameras: LiveView mounts only for a committed recording (or a
  // deep-link seek). The first scrub frame used to flip `isRecorded` and dial
  // live; a gap then kept the live peer. Play is the only wake.
  /**
   * Close the clip AND forget the seed.
   *
   * The seed is what a freshly mounted page opens on. Left behind, a later
   * remount would replay a clip nobody asked for — and while it stood, the
   * mount gate had a reason to keep a sleeping camera's player up.
   */
  const closeClipStage = useCallback((): void => {
    setEmbedInitialClip(undefined)
    clipStage.close()
  }, [clipStage])

  /**
   * Go-live LEAVES the clip — the operator's answer to "where does exiting a
   * clip land you": go-live goes to the live view; prev/next keep you in the
   * list (`clip-transport.ts`, `planClipExit`).
   *
   * The server already leaves the clip on `goLive` in one dispatch (D570);
   * this is the app's half, which did not exist: `playback.goLive()` ran the
   * machine and the sink and never touched the stage, so the frame went on
   * "holding" a clip the server had dropped. Stage first, machine second —
   * closing the stage is what lets a held camera's mount gate drop the
   * player (its sink refuses to dial), and what stops a normal camera's
   * remount from reopening the seed.
   */
  const leaveClipToLive = useCallback((): void => {
    closeClipStage()
    playback.goLive()
  }, [closeClipStage, playback])

  const recordedSessionMountedRef = useRef(false)
  /** The clip on the frame right now — the only reason to hold a held camera's
   *  player up, and it ends when the clip does. */
  const clipHoldingFrame = clipStage.stage.kind === 'clip' ? clipStage.stage.clipId : null

  /**
   * RE-ASSERT the held clip whenever a player is there to hear it.
   *
   * The command used to be fired once, at the tap, and dropped when
   * `liveRef.current` was null. The trace from the operator's session:
   *
   *   08:13:39  open: port  hasPlayer: false      ← tap dropped
   *   08:13:39  connecting ×3, mount→playing      ← the tap MOUNTED the player
   *   08:13:59  playing → connecting              ← reconnect, the clip is gone
   *
   * So tapping a clip mounted the player, and the player was born on the LIVE
   * edge: *"faccio partire una clip → parte la live"*. Prev/next ran the same
   * dispatch and fell in the same hole, which is why they "did nothing".
   *
   * `initialClip` covers only the case where there is no component yet — its
   * payload is read AT PAGE LOAD — and `liveRef.current === null` also means
   * "mounted this very render, ref not attached". One branch, two situations,
   * and the second one was silent. A clip on the stage is a STATE, so it is
   * re-asserted idempotently (`clip-assert-on-player.ts`), and a reconnect —
   * which drops the clip on the server side too — clears the record so it is
   * asserted again rather than assumed.
   */
  useEffect(() => {
    const playerPresent = liveRef.current !== null
    assertedClipRef.current = assertionAfterPlayerChange(
      assertedClipRef.current,
      playerPresent,
      clipHearing,
    )
    if (
      !shouldAssertClip({
        heldClipId: clipHoldingFrame,
        playerPresent,
        playerState: clipHearing,
        assertedClipId: assertedClipRef.current,
      })
    ) {
      return
    }
    if (clipHoldingFrame === null) return
    noteClipOpenStep('assert', {
      clipId: clipHoldingFrame,
      playerState: playerStatus.state,
    })
    assertedClipRef.current = clipHoldingFrame
    // The hook re-sends exactly what it sent the first time — the FILE id, the
    // provider and the profile. The stage knows which clip the operator
    // picked; only the hook knows what was dispatched for it.
    // "Only if missing": a page opened on this clip has said it to the hub itself, before or after this moment, and a
    // second one makes the hub start the file again.
    clipStage.ensure()
  }, [clipHoldingFrame, clipHearing, clipStage])
  /** The held clip's own start, for every label around the picture. */
  const clipEpochOnFrame = clipStartOnFrame(frameClips, clipStage.stage)
  const mountLiveView = shouldMountLiveView({
    liveHeld: paused,
    mode: playback.state.mode,
    playhead: playback.state.playhead,
    recordedSeekMs: embedInitialSeek ?? null,
    keepRecordedSession: recordedSessionMountedRef.current,
    // The STAGE, not the seed. The seed is a one-shot config value; the reason
    // to hold the player up is that a clip is on the frame RIGHT NOW.
    //
    // Reading the seed kept the gate armed for ever, because nothing cleared
    // it: the player stayed mounted after the clip ended and a sleeping
    // battery camera was dialled live — it woke, which is the one thing this
    // gate exists to prevent (reported 2026-09-21, and introduced by the fix
    // that mounted for a clip in the first place).
    initialClipId: clipHoldingFrame,
  })
  recordedSessionMountedRef.current = mountLiveView
  // First recorded entry while the player is unmounted: the commit's sink.seek
  // would hit a null ref. Seed the same config-carried seek the deep-link uses
  // so the embed enters recorded the moment its channel opens — never live first.
  const seedRecordedEntryIfUnmounted = (epoch: number): void => {
    if (!paused) return
    if (liveRef.current != null) return
    dropLiveOpen(deviceId)
    pendingInitialSeek.current = epoch
    setEmbedInitialSeek(epoch)
  }
  const onSeek = useCallback(
    (epoch: number, source: ScrubSource): void => {
      seedRecordedEntryIfUnmounted(epoch)
      playback.seek(epoch, source)
    },
    [paused, playback],
  )
  const onScrubCommit = useCallback(
    (epoch: number, source: ScrubSource): void => {
      seedRecordedEntryIfUnmounted(epoch)
      playback.commitScrub(epoch, source)
    },
    [paused, playback],
  )
  const finishLiveCapture = async (): Promise<{ mime: string; base64: string } | null> => {
    if (!capturingRef.current) return null
    capturingRef.current = false
    setCapturing(false)
    setCaptureStartedAt(null)
    try {
      return (await liveRef.current?.stopLiveCapture()) ?? null
    } catch {
      notice({ title: t('v2.theater.recordLive'), message: t('v2.theater.recordFailed') })
      return null
    }
  }
  const shareLiveClip = async (clip: { mime: string; base64: string }): Promise<void> => {
    const ext = captureFileExtension(clip.mime)
    const uri = `${FileSystem.cacheDirectory}live-${deviceId}-${Date.now()}.${ext}`
    await FileSystem.writeAsStringAsync(uri, clip.base64, {
      encoding: FileSystem.EncodingType.Base64,
    })
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: clip.mime || (ext === 'webm' ? 'video/webm' : 'video/mp4'),
        UTI: ext === 'webm' ? 'public.movie' : 'public.mpeg-4',
      })
    }
  }
  /**
   * The rescue prompt for a capture the OPERATOR did not stop.
   *
   * Pausing, the picture becoming a wall, or leaving the live edge all tear the
   * recorder down mid-clip. The bytes exist and nobody has said what to do with
   * them, so they are offered. It is deliberately NOT the ending of a normal
   * capture any more: that one ends on Keep or Discard, pressed, and a dialog
   * asking the same question again after the operator already answered it is
   * the second affordance this screen was told not to grow.
   */
  const promptKeepLiveClip = (clip: { mime: string; base64: string }): void => {
    void (async (): Promise<void> => {
      const keep = await confirm({
        title: t('v2.theater.keepClipTitle'),
        confirmLabel: t('v2.theater.shareClip'),
        cancelLabel: t('v2.theater.discardClip'),
      })
      if (!keep) return
      await shareLiveClip(clip)
    })()
  }
  const startLiveCapture = (): void => {
    capturingRef.current = true
    setCapturing(true)
    setCaptureStartedAt(Date.now())
    liveRef.current?.startLiveCapture()
  }
  const keepLiveCapture = (): void => {
    void (async () => {
      const result = await finishLiveCapture()
      if (result) await shareLiveClip(result)
    })()
  }
  const discardLiveCapture = (): void => {
    // The recorder is still stopped: the clip lives inside the WebView until it
    // is, and a discard that only hid the chip would leave it writing. The
    // bytes come back and are dropped here — nothing is written to disk, so
    // there is nothing to clean up.
    void finishLiveCapture()
  }
  const onLiveCaptureError = (): void => {
    capturingRef.current = false
    setCapturing(false)
    setCaptureStartedAt(null)
    notice({ title: t('v2.theater.recordLive'), message: t('v2.theater.recordFailed') })
  }
  const onLiveCaptureEnded = (clip: LiveClipBytes): void => {
    if (!capturingRef.current) return
    capturingRef.current = false
    setCapturing(false)
    setCaptureStartedAt(null)
    promptKeepLiveClip(clip)
  }
  /**
   * The live half of the bar's ONE record control (`record-control.ts` picks
   * which half the mode gets).
   *
   * Assembled here rather than inline in the JSX: an object literal built in
   * the element is render-phase data as far as the React Compiler is concerned,
   * and the `Date.now()` inside `startLiveCapture` then reads as an impure call
   * during render (`react-hooks/purity`).
   */
  const liveCaptureBinding: LiveCaptureFlow = {
    capturing,
    // The SAME formatter the selection's duration uses, so the two chips read
    // alike in the slot they share.
    elapsedLabel: formatSelectionDuration(captureElapsedSec * 1000),
    onStart: startLiveCapture,
    onKeep: keepLiveCapture,
    onDiscard: discardLiveCapture,
  }
  // The recorded-export selection, in one hook: the MODE is the playback
  // machine's (`selectionAnchor`), the hub call is `use-export-selection.ts`'s.
  const exportSelection = useExportSelection(deviceId, name, playback)

  // The frame on screen, cut by the embed player (live or recorded) and put in
  // the Activity list. The player's own capture, never a hub call: the operator
  // asked for the picture they are looking at, and the hub only knows the
  // camera's present.
  const takeSnapshot = useSnapshotCapture({
    deviceId,
    cameraName: name,
    getPlayer: () => liveRef.current,
    getAtMs: () => selectActiveEpoch(playback.state),
  })

  // A clip taking the frame ends a running capture exactly as leaving the live
  // edge does: the <video> is about to show a stored file, and a recorder left
  // running would capture it as if it were the live picture
  // (`clip-transport.ts`, `shouldEndLiveCapture`). The machine stays `live`
  // under a clip (D570), so the mode alone never fired this.
  const clipHeld = clipStage.stage.kind === 'clip'
  useEffect(() => {
    if (!shouldEndLiveCapture({ mode: playback.state.mode, clipHeld })) return
    if (!capturingRef.current) return
    void (async () => {
      const result = await finishLiveCapture()
      if (result) promptKeepLiveClip(result)
    })()
  }, [playback.state.mode, clipHeld])
  // The embed's last recorded state was `error` — the only failure signal under
  // a clip, where the machine does not adopt it (see `resolvePlayRecovery`).
  const embedFailedRef = useRef(false)
  const onToggleRecPause = useCallback(() => {
    // PURE state updater + side effect OUTSIDE it. The old shape called
    // `setRate` inside the updater, and React may invoke an updater more than
    // once — captured on-device as setRate 1→0→1→0 flapping within 300 ms:
    // pause became unreliable, jogs resumed playing, and recorded audio kept
    // sounding through "pause".
    //
    // A recording that FAILED has no pointer on the hub to resume: a rate
    // change moves nothing, and the operator pressed play again and again.
    // Play re-enters playback at the cursor instead — the playhead the machine
    // kept through the error — so one press always recovers.
    const recovery = resolvePlayRecovery({
      mode: playback.state.mode,
      playhead: playback.state.playhead,
      clip: clipStage.stage.kind === 'clip' ? { offsetMs: clipStage.progress.positionMs } : null,
      embedFailed: embedFailedRef.current,
    })
    if (recovery.kind === 'clip') {
      // A clip recovers on its own FILE-relative axis: the same file, where it
      // stood. An absolute epoch here would be read as an offset into the file.
      log.info('playback', 'play after error → re-open the clip at its position', {
        tags: { deviceId },
        offsetMs: recovery.offsetMs,
      })
      embedFailedRef.current = false
      setRecPaused(false)
      clipStage.replay(recovery.offsetMs)
      if (speed !== 1) liveRef.current?.setRate(speed)
      return
    }
    if (recovery.kind === 'epoch') {
      log.info('playback', 'play after error → re-enter at the cursor', {
        tags: { deviceId },
        epoch: recovery.epochMs,
      })
      embedFailedRef.current = false
      setRecPaused(false)
      // `adoptSeek` + a direct player seek, not `playback.seek`: the machine's
      // commit dedupe would swallow a press within 2 s of the last seek to the
      // same instant — and that instant is exactly where this one goes.
      playback.adoptSeek(recovery.epochMs, 'timeline')
      liveRef.current?.seek(recovery.epochMs)
      if (speed !== 1) liveRef.current?.setRate(speed)
      return
    }
    const next = !recPaused
    setRecPaused(next)
    liveRef.current?.setRate(next ? 0 : speed)
  }, [recPaused, speed, playback, deviceId, clipStage])
  const onClipsFinished = useStopAtClipsEnd(deviceId, liveRef, setRecPaused)
  const onSelectRate = useCallback(
    (next: number) => {
      setSpeed(next)
      chooseClipRate()
      // Apply immediately while playing; while paused it becomes the resume rate.
      if (!recPaused) liveRef.current?.setRate(next)
    },
    [recPaused, chooseClipRate],
  )
  const onStepFrame = useCallback(
    (dir: 1 | -1) => {
      const press = stepTracer.begin(dir === 1 ? 'frame-forward' : 'frame-back')
      stepLog('press', deviceId, press, {
        dir,
        recPaused,
        speed,
        mode: playback.state.mode,
        playhead: playback.state.playhead,
        active: selectActiveEpoch(playback.state),
        hasPlayer: liveRef.current != null,
      })
      // The server treats stepFrame as atomic pause+jog; mirror that state
      // locally without a separate setRate message that can race the jog.
      if (!recPaused) setRecPaused(true)
      liveRef.current?.stepFrame(dir, press.id)
    },
    [recPaused, speed, playback, deviceId],
  )

  // Settling the initial seek. 'adopt' = the embed already honoured the
  // config-carried instant (it is playing the target) — move the MACHINE into
  // playback without re-driving the player; 'seek' = the embed ignored (or
  // failed) it — fire the deferred RN-bridge seek exactly as before.
  const settleInitialSeek = useCallback(
    (action: 'adopt' | 'seek'): void => {
      const pending = pendingInitialSeek.current
      if (pending === null) return
      pendingInitialSeek.current = null
      setEmbedInitialSeek(undefined)
      if (action === 'adopt') playback.adoptSeek(pending, 'cluster')
      else playback.seek(pending, 'cluster')
    },
    [playback],
  )
  // The question about a moment that could not be shown leaves with the camera it is about.
  const entryQuestionRef = useRef<AbortController | null>(null)
  useEffect(() => () => entryQuestionRef.current?.abort(), [deviceId])
  const offerEntryAgain = useCallback(
    async (entry: EntrySeek): Promise<void> => {
      const question = new AbortController()
      entryQuestionRef.current = question
      const again = await confirm({
        title: t('v2.theater.entryUnavailable'),
        // A held camera is not dialled: it stays on its poster until somebody presses play.
        message: t(liveHeldRef.current ? 'v2.theater.entryUnavailableHeld' : 'v2.theater.entryUnavailableLive'),
        confirmLabel: t('v2.theater.entryUnavailableRetry'),
        cancelLabel: t('v2.common.ok'),
        signal: question.signal,
      })
      if (!again) return
      // As the page was opened: a new player that carries the moment, judged as an entry again.
      entryAtRef.current = entry
      pendingInitialSeek.current = entry.atMs
      setEmbedInitialSeek(entry.atMs)
      setLiveReloadKey((k) => k + 1)
    },
    [confirm, t],
  )
  // The recorded tier the embed is really on — drawn as a small badge by the
  // play control, never a message: the operator asked for High, the hub had
  // Mid here, the bar says so and nothing else moves.
  const [servedTier, setServedTier] = useState<ServedProfileReport | null>(null)
  const servedTierRef = useRef<ServedProfileReport | null>(null)
  servedTierRef.current = servedTier
  // What the page says of a live picture on the hub's own connection. With the other protocol chosen nobody says it.
  const liveNotes = useLiveNotes(deviceId, playback.state.mode === 'live' && !clipHeld)
  const streamDebugSample = useStreamDebugStore((state) => state.samples[deviceId] ?? null)
  const autoProfile = resolveAutoProfileBadge({
    quality,
    isLive: playback.state.mode === 'live',
    recorded: servedTier,
    sample: streamDebugSample,
    nowMs: Date.now(),
  })
  // After AppState foreground the host reconnects the WebRTC peer; the broker's
  // recorded pointer is gone unless we playRecorded at the machine playhead.
  const pendingRecordedReassertRef = useRef(false)
  const reassertEpochRef = useRef<number | null>(null)
  const reassertProfileRef = useRef<string | null>(null)
  const playbackModeRef = useRef(playback.state.mode)
  playbackModeRef.current = playback.state.mode
  const activeEpochRef = useRef(selectActiveEpoch(playback.state))
  activeEpochRef.current = selectActiveEpoch(playback.state)
  const clipHoldingFrameRef = useRef<string | null>(null)
  clipHoldingFrameRef.current = clipHoldingFrame
  const onPeerReconnect = useCallback((): void => {
    if (
      !shouldReassertRecordedOnReconnect({
        playbackMode: playbackModeRef.current,
        playheadEpoch: activeEpochRef.current,
        clipHoldingFrame: clipHoldingFrameRef.current,
      })
    ) {
      return
    }
    const epoch = activeEpochRef.current
    if (epoch === null) return
    reassertEpochRef.current = epoch
    reassertProfileRef.current = resolveRecordedProfileForReconnect(
      liveTarget,
      servedTierRef.current?.profile ?? null,
    )
    pendingRecordedReassertRef.current = true
  }, [liveTarget])
  useEffect(() => {
    if (!pendingRecordedReassertRef.current) return
    if (playerStatus.state !== 'playing') return
    const epoch = reassertEpochRef.current
    const profile = reassertProfileRef.current
    pendingRecordedReassertRef.current = false
    reassertEpochRef.current = null
    reassertProfileRef.current = null
    if (epoch === null || profile === null) return
    if (playbackModeRef.current === 'live') return
    log.info('playback', 'foreground reconnect → playRecorded', {
      tags: { deviceId },
      epoch,
      profile,
    })
    liveRef.current?.playRecorded(epoch, profile)
    if (recPaused) liveRef.current?.setRate(0)
  }, [playerStatus.state, deviceId, recPaused])
  const reportClipPlayerState = clipStage.reportPlayerState
  const onEmbedPlaybackState = useCallback(
    (embed: Parameters<typeof playback.reportEmbedState>[0]): void => {
      // A state the player reports right after a press can flip `recPaused` back
      // (`playing`), which the next press then reads (planning#1295).
      // Only a CHANGE: a repeated report must not spend the after-step budget
      // the seek that explains a rewind needs.
      if (lastEmbedStateRef.current !== embed) {
        lastEmbedStateRef.current = embed
        noteStepCommand(deviceId, 'embed-state', { embed, recPaused })
      }
      const entry = entryAtRef.current
      if (entry !== null && entry.deviceId === deviceId) {
        const step = entrySeekStep({ entryMs: entry.atMs, embed, activeEpochMs: activeEpochRef.current })
        if (step !== 'waiting') entryAtRef.current = null
        if (step === 'empty') {
          log.info('playback', 'nothing to play at the moment the page was opened at: live instead', { tags: { deviceId }, entryMs: entry.atMs })
          embedFailedRef.current = false
          playback.goLive()
          void offerEntryAgain(entry)
          return
        }
      }
      playback.reportEmbedState(embed)
      embedFailedRef.current = embed === 'error'
      // The clip's own wait: the machine ignores `loading` (it adopts only
      // gap/error while in playback), so under a clip the report has to reach
      // the stage or the ring never clears.
      reportClipPlayerState(embed)
      if (embed === 'paused') setRecPaused(true)
      else if (embed === 'playing') setRecPaused(false)
      // A held camera that landed on a gap/error must drop the entry seek so
      // a later go-live (mode back to live with recordedSeekMs still set)
      // cannot remount the live peer.
      if (embed === 'gap' || embed === 'error') {
        pendingInitialSeek.current = null
        setEmbedInitialSeek(undefined)
      }
      // The FIRST embed state report settles the pending `?at=` seek: a
      // recorded-flow state confirms the config-carried seek (adopt, never
      // re-seek); live/error means an old embed / a failed start (fall back to
      // the RN-bridge seek, as this handler always did).
      settleInitialSeek(resolveInitialSeekAction(embed))
    },
    [playback, settleInitialSeek, reportClipPlayerState, deviceId, recPaused, offerEntryAgain],
  )

  const [muted, setMuted] = useState(true)
  // Apply the persisted "audio on open" MODE once both documents have hydrated
  // (the global mode and this camera's remembered choice), then leave the
  // user's manual mute toggles alone. Starts muted and only ever moves off it
  // deliberately — the wait for storage must never itself be a moment of sound.
  const audioApplied = useRef(false)
  useEffect(() => {
    if (hydrated && prefsHydrated && !audioApplied.current) {
      audioApplied.current = true
      setMuted(opensMuted(settings.stream.audioOnOpen, storedAudioOn))
    }
  }, [hydrated, prefsHydrated, settings.stream.audioOnOpen, storedAudioOn])

  // The picture layers (boxes, motion regions, parked objects, discarded
  // ghosts) are drawn by the embed; `overlay.layers` reaches it through
  // `overlayBridge` below.
  const streamAspect = useStreamAspect(deviceId)
  const deviceInfoPosition = useSettingsStore((s) => s.settings.deviceInfo)
  // Fullscreen: the browser's API on the web, the app's own `fill` flag
  // elsewhere — `hooks/use-stream-fullscreen`, shared with the wall.
  const {
    fullscreen,
    toggle: onToggleFullscreen,
    ref: fullscreenRef,
    offeredOnPlatform: fullscreenPlatformOffered,
  } = useStreamFullscreen()
  // Controls visibility is owned here so the stage's single-tap gesture (not a
  // touch-stealing overlay Pressable) can toggle it alongside pinch/pan.
  const [controlsVisible, setControlsVisible] = useState(true)
  // The fullscreen PTZ pad (`PtzOverlay`), opened by its disc in the on-video
  // cluster (operator, 2026-10-23). A press on the pad bumps `chromeActivity`,
  // which restarts the discs' auto-hide: steering is using the chrome.
  const [ptzOverlayOpen, setPtzOverlayOpen] = useState(false)
  const onTogglePtzOverlay = useCallback(() => setPtzOverlayOpen((open) => !open), [])
  const [chromeActivity, setChromeActivity] = useState(0)
  const onChromeActivity = useCallback(() => setChromeActivity((n) => n + 1), [])
  // Where the timeline sits in landscape fullscreen: off, over the stream, or
  // beside it. Seeded from the last choice on this device and written back on
  // every change; it is only ever APPLIED in `fill` (`timelineDock` below), so
  // rotating to portrait does not lose it.
  const [dockChoice, setDockChoice] = useState<TimelineDock>(settings.stream.landscapeTimeline)
  const setTimelineDock = useCallback(
    (next: TimelineDock) => {
      setDockChoice(next)
      setStreamDefault('landscapeTimeline', next)
    },
    [setStreamDefault],
  )
  // The robot's drive overlay reaches the timeline's controls panel through
  // this handle: in `fill` the panel rides the drawer, so the "…" opens the
  // drawer AND asks for the `ptz` kind — the toolbar chip's own — rather than
  // a second panel of its own (operator, 2026-09-06).
  const timelineRef = useRef<TheaterTimelineHandle>(null)
  const onOpenDriveControls = useCallback(() => {
    // Over the stream unless it is already on screen (beside it counts).
    setDockChoice((dock) => (dock === 'off' ? 'overlay' : dock))
    timelineRef.current?.openControls()
  }, [])

  // Timeline zone filter (v0, client-side): the rect is DRAWN over the video
  // box (ZoneDrawOverlay) but consumed by the timeline, so the screen owns
  // both the active zone and the drawing flag. Camera-specific geometry —
  // dropped when the device changes (render-time adjustment, no effect).
  const [timelineZone, setTimelineZone] = useState<ZoneShape | null>(null)
  const [zoneDrawing, setZoneDrawing] = useState(false)
  // The zone's own reset moved into the ONE camera-swap block below — see
  // `shownDeviceId`. It was the only piece of per-camera state that already
  // handled a device change in place, and it is the pattern the rest now follow.
  const onRequestZoneDraw = useCallback(() => setZoneDrawing(true), [])
  // Turns the whole zone flow off: cancels a drawing in progress AND drops the
  // applied zone, back to the normal timeline.
  const onClearZone = useCallback(() => {
    setZoneDrawing(false)
    setTimelineZone(null)
  }, [])
  const onZoneConfirm = useCallback((zone: ZoneShape) => {
    setTimelineZone(zone)
    setZoneDrawing(false)
  }, [])
  const onZoneCancel = useCallback(() => setZoneDrawing(false), [])

  // The two numbers the operator says disagree, compared for the first time.
  // `reportPosition` feeds the machine as before; the extra work is only a
  // measurement, and it logs at most once per DIVERGENCE_REPORT_INTERVAL_MS so
  // a standing drift is one line a spell rather than one per position message.
  const lastDivergenceAtRef = useRef<number | null>(null)
  // Finger down → first scrub frame PAINTED. The embed has emitted this all
  // along and nothing consumed it, so the decode+paint leg of a drag — the
  // half the hub cannot see — had no number at all.
  const onScrubDrawn = useCallback((): void => {
    scrubFramePainted(deviceId)
  }, [deviceId])

  // The frame the player PRESENTED (planning#728 P2): a ref the overlay clock
  // polls, so a 5 Hz report never re-renders this screen.
  const presentedRef = useRef<PresentedReport | null>(null)
  const onPlayerPresented = useCallback((epochMs: number) => {
    presentedRef.current = { epochMs, atWall: Date.now() }
  }, [])
  const reportClipPosition = clipStage.reportPosition
  const onPlayerPosition = useCallback(
    (epochMs: number) => {
      // While a clip holds the frame the number is FILE-RELATIVE — the
      // parameter's name lies — and it belongs to the clip surface, not to
      // the machine: fed through, it landed as a playhead of 1970 on a
      // timeline that had been scrubbed before the clip was opened.
      if (reportClipPosition(epochMs)) return
      // Belt and braces for the config-carried initial seek: only the recorded
      // feeder ever emits positions, so a position with the seek still pending
      // proves the embed entered recorded on its own — adopt BEFORE reporting,
      // so the machine is in playback mode (with the anchor armed) when this
      // very report reconciles.
      settleInitialSeek('adopt')
      entryAtRef.current = null
      playback.reportPosition(epochMs)
      const nowMs = Date.now()
      const report = evaluateDivergence({
        indicatorEpoch: selectActiveEpoch(playback.state),
        playerEpoch: epochMs,
        nowMs,
        lastReportAt: lastDivergenceAtRef.current,
        mode: playback.state.mode,
      })
      if (report === null) return
      lastDivergenceAtRef.current = nowMs
      log.warn('theater:divergence', 'indicator and stream disagree', {
        deviceId,
        deltaMs: report.deltaMs,
        indicatorAhead: report.indicatorAhead,
        indicatorEpoch: selectActiveEpoch(playback.state),
        playerEpoch: epochMs,
        mode: playback.state.mode,
        seekAnchor: playback.state.seekAnchor,
        seekLanded: playback.state.seekLanded,
      })
    },
    [playback, deviceId, settleInitialSeek, reportClipPosition],
  )

  /**
   * The manual toggle of THIS view. A grid / wall keeps its own audio and never
   * writes this remembered choice (planning#1260); this is its only writer. Every automatic mute (opening, a camera swap) is deliberately
   * silent here: remembering those would make the memory a copy of the last
   * RESOLUTION instead of the last decision, and `last-selected` would
   * eventually just mean "muted".
   */
  const { isSoundBlocked } = liveNotes
  const onToggleMute = useCallback(() => {
    // Not the functional `setMuted(m => …)` form: persisting is a side effect
    // and a state updater must stay pure (React may call it twice).
    const next = !muted && !isSoundBlocked
    // It is on already, and shown off because the browser holds it back.
    if (isSoundBlocked) liveRef.current?.unmuteAgain()
    setMuted(next)
    setCameraAudioOn(deviceId, !next)
  }, [muted, isSoundBlocked, deviceId, setCameraAudioOn])
  /**
   * Single tap on a switcher row (or a reel card) → SWITCH the detail view to
   * that camera, AT THE MOMENT THIS SCREEN IS SHOWING.
   *
   * ## The instant travels (2026-09-12, D483)
   *
   * This used to send "minimal params (no `?at`) — the new camera opens LIVE",
   * and that sentence is now false: the operator asked for «se sono in playback
   * deve rimanere allo stesso istante sulla nuova camera». So the gesture means
   * "camera B at the moment I am looking at" — exactly the verb the reel's
   * on-demand entry point carries, and both read the same computation
   * (`lib/viewed-instant.ts`).
   *
   * Live carries NOTHING, which is the half that would break silently: an
   * `?at=<now>` would open camera B in RECORDED playback a fraction of a second
   * behind the live edge — a feeder, a seek, and a picture that never catches
   * up — for a gesture the operator reads as "show me this camera". `atParam`
   * owns that rule and asserts both directions.
   *
   * ## What is unchanged, and why
   *
   * `replace`, not `push`: backing out still returns to the LIST, and that
   * gesture carries meaning (see `forgetLastCamera` below — backing out of a
   * camera is the operator finishing with it).
   *
   * And the route still changes, so the screen still REMOUNTS. That is the
   * operator's other request («cambia semplicemente la camera nello scope
   * corrente senza ricaricare tutto») and it is deliberately not answered here:
   * the id is a path SEGMENT, so changing camera changes the route. The
   * in-place swap is a separate piece of work whose finding is recorded in
   * `docs/history/sessions.md` — the embed can ALREADY do it
   * (`embed/src/embed/set-device-command.ts`) and the host has no command to
   * ask. Carrying the instant is correct either way: `?at=` is what expresses
   * it today and `setDevice` would carry the same number tomorrow, so this
   * change is not work that the in-place swap throws away.
   *
   * A camera with no footage at that instant is NOT pre-checked. The coverage
   * read is per-day and cached, so a stale "no coverage" would refuse a valid
   * seek; instead the new screen opens at the instant and says so — the embed
   * reports `gap`, the playback bar draws it, and the heatmap tape shows no
   * band under the cursor. The line below is what makes the case findable.
   */
  const onSwitchCamera = useCallback(
    (id: number) => {
      if (id === deviceId) return
      noteLiveOpen(id, 'switch')
      const instant = viewedInstant(selectActiveEpoch(playback.state))
      log.info('theater', 'switch camera', {
        tags: { deviceId: id },
        from: deviceId,
        carrying: instant.kind === 'at' ? instant.atMs : 'live',
      })
      router.replace(`/camera/${id}${carriedAtParam(instant)}`)
    },
    [router, deviceId, playback.state],
  )
  // Multiselect (2+) → an ON-THE-FLY grid of the selected cameras: a transient
  // route-param grid (`/grid/adhoc?devices=…`), never persisted (see
  // GridViewScreen ad-hoc mode). Full-screen on every form factor.
  // The shelf's per-camera bar posts the SAME intent a wall tile posts, and it
  // is answered by the SAME host (`GridCellPanelOverlay`) — so PTZ, linked
  // devices and the view-options menu for another camera are not a third
  // implementation. The panel carries its own device id, so "a panel is open"
  // and "there is a camera to open it for" cannot disagree.
  const [cellPanel, setCellPanel] = useState<GridCellPanel | null>(null)
  // Backing out of THIS camera is the operator finishing with it — the one
  // gesture (with pressing Cameras while on it) that clears the remembered
  // camera. Leaving for another tab deliberately does not.
  const forgetLastCamera = useLastCameraStore((st) => st.forget)
  const onShelfPanel = useCallback((kind: GridCellPanelKind, id: number): void => {
    setCellPanel({ kind, deviceId: id })
  }, [])
  /**
   * A reel card asked for the on-demand player (D483): THAT camera, at the
   * moment THIS screen is showing.
   *
   * The instant is resolved here because the screen owns the playback machine —
   * a card that read `activeEpoch` would re-render on every tick of the
   * playhead, and the reel is a list of them. `resolveReelInstant` turns the
   * machine's live edge (`activeEpoch === null`) into `'live'` — never into
   * wall-clock now, which the embed would open as a recorded seek.
   */
  const onShelfOpenPlayback = useCallback(
    (id: number): void => {
      noteLiveOpen(id, 'overlay')
      openOnDemandPlayer({
        deviceId: id,
        atMs: resolveReelInstant(selectActiveEpoch(playback.state)),
      })
    },
    [playback.state],
  )
  const closeCellPanel = useCallback((): void => setCellPanel(null), [])
  const { data: allCameras } = useCameras()
  // The panel is kept only while its camera is still one the shelf could have
  // offered — the wall's own rule, reused. A panel left open for a camera that
  // has gone (a removal, a narrowed permission) describes something the
  // operator cannot see, and its linked devices would still be actionable.
  const shelfPanel = useMemo(
    () =>
      resolveCellPanel(
        cellPanel,
        (allCameras ?? []).map((c) => c.id),
      ),
    [cellPanel, allCameras],
  )
  const shelfPanelCamera = (allCameras ?? []).find((c) => c.id === shelfPanel?.deviceId)
  const shelfPanelCameraName = shelfPanelCamera?.name ?? ''
  const shelfPanelHasPtz =
    canActuate && (shelfPanelCamera?.features ?? []).includes(FEATURE.ptz)

  // Tapping the meter on the video moves it: the fast spatial way, and it
  // writes to the SAME document the panel edits, so the two never disagree.
  // The meter is drawn by the embed; its tap arrives as an intent and the
  // picker stays native.
  const [audioPickerOpen, setAudioPickerOpen] = useState(false)
  const onCloseAudioPicker = useCallback(() => setAudioPickerOpen(false), [])
  const onSetAudioPosition = useCallback(
    (position: OverlayPosition) => {
      onSetOverlay(placeOverlay(overlay, 'audioMeter', position))
      setAudioPickerOpen(false)
    },
    [onSetOverlay, overlay],
  )
  const onOverlayPress = useCallback((id: string) => {
    if (id === 'audioMeter') setAudioPickerOpen(true)
  }, [])
  const onToggleControls = useCallback(() => setControlsVisible((v) => !v), [])
  const onHideControls = useCallback(() => setControlsVisible(false), [])

  // System PiP — one button, and the same request the downward fling makes.
  // It must show LIVE: a request made while scrubbing would otherwise
  // picture-in-picture the playhead. goLive REMOUNTS the WebView, so PiP waits
  // until the NEW session is playing. We do NOT change Stack `presentation`
  // here: flipping card → transparentModal remounts the native screen and
  // kills the session (operator-visible error, 2026-08-23).
  //
  // The wait is a resolver, not a flag, because the request is not answered
  // until the whole chain (go live → PiP → confirmed) has come back — see
  // `pip-handoff.ts`, and `live/use-system-pip.ts` for the hook that parks it.
  const goLiveForPip = useCallback((): void => {
    setPlayerStatus({ state: 'connecting' })
    leaveClipToLive()
  }, [leaveClipToLive])
  const startSystemPip = useCallback(
    (): Promise<PipStartResult> => liveRef.current?.startPip() ?? Promise.resolve('unavailable'),
    [],
  )
  // The sequence, the go-live gate and the waiter are `live/use-system-pip.ts`
  // — shared with the on-demand overlay, which asks for the same window from
  // its own `LiveViewHandle`. This screen supplies only its own remount.
  const systemPip = useSystemPip({
    mode: playback.state.mode,
    playerState: playerStatus.state,
    goLive: goLiveForPip,
    startPip: startSystemPip,
  })
  const pressSystemPip = systemPip.request
  const onStartSystemPip = useCallback((): void => {
    // Before the go-live the request makes by itself, which is not the viewer's.
    timelineMeasure.end('pip')
    pressSystemPip()
  }, [pressSystemPip, timelineMeasure])

  // ── The camera swapped IN PLACE (D483) ─────────────────────────────────────
  //
  // The route used to carry `key={deviceId}`, so a camera change remounted this
  // whole screen and every piece of per-camera state was reset for free. The
  // key is gone — the operator asked for «cambia semplicemente la camera nello
  // scope corrente senza ricaricare tutto» — so the reset is explicit, HERE,
  // and this block is the whole of it.
  //
  // A render-time adjustment and not an effect, which is the pattern the zone
  // state already used in this file. It matters: the reset lands in the SAME
  // commit as the new `deviceId`, so nothing downstream ever observes the new
  // camera next to the old camera's state. An effect would leave exactly that
  // gap for one paint, and a stale read there is a silent wrong-camera bug.
  //
  // The audit behind this list is in `docs/history/sessions.md`. The rule it
  // settled: state that describes THE CAMERA resets; state that describes THE
  // SCREEN survives. `fullscreen`, `controlsVisible`, `landscapeDrawerOpen` and
  // the measured container width are the screen's and are deliberately absent.
  const [shownDeviceId, setShownDeviceId] = useState(deviceId)
  if (shownDeviceId !== deviceId) {
    setShownDeviceId(deviceId)

    // The instant the gesture carries. Read from the machine BEFORE it is
    // reset, because right now it still holds the camera we are leaving.
    const carried = viewedInstant(selectActiveEpoch(playback.state))
    const carriedMs = carried.kind === 'at' ? carried.atMs : undefined

    // The playhead. Reset AND seeded in one action — see `SWAP_CAMERA` for why
    // `GO_LIVE` + `adoptSeek` would not do (a locked machine silently previews).
    playback.swapCamera(carriedMs ?? null)

    // What the player is told to open at. Re-seeded, never merely cleared, or
    // a swap while scrubbing would open the new camera live.
    setEmbedInitialSeek(carriedMs)
    // A clip is a file of the camera being left.
    closeClipStage()

    // Transport. A rate or a pause chosen for the old camera is not a
    // preference about the new one, and `recPaused` left true would open the
    // new camera stopped with no visible cause.
    setSpeed(1)
    setRecPaused(false)
    setPauseChoice(null)

    // The picture. `playerStatus` is the loudest of these: left on `playing` it
    // says the NEW camera is up before it has connected, which suppresses the
    // connecting indicator and the poster.
    setPlayerStatus({ state: 'connecting' })
    setServedTier(null)
    // The new camera opens under the same rule a fresh open does — the mode,
    // resolved against THAT camera's memory. `storedAudioOn` and
    // `storedQuality` are already the new camera's: `deviceId` changed before
    // this render-time reset runs.
    setMuted(opensMuted(settings.stream.audioOnOpen, storedAudioOn))
    setQuality(storedQuality ?? 'auto')

    // Camera-specific chrome and overlays.
    setTimelineZone(null)
    setZoneDrawing(false)
    setCellPanel(null)
    setPtzOverlayOpen(false)
    setAudioPreviewUntil(0)

    // A live capture belongs to the session being replaced. The remount used to
    // drop it by destroying the component; now it has to be dropped on purpose,
    // and said out loud — the same treatment the wall transition already gives
    // it.
    setCapturing(false)
    setCaptureStartedAt(null)
    setCaptureElapsedSec(0)

    log.info('theater', 'camera swapped in place', {
      tags: { deviceId },
      from: shownDeviceId,
      carrying: carriedMs ?? 'live',
    })
  }

  /**
   * The REF half of the same swap reset.
   *
   * Split from the render-time block above because a ref WRITTEN during render
   * is what `react-hooks/refs` exists to reject, and it is right to: a ref is
   * not render state. The split is safe precisely because none of these are
   * READ during render — every one of them is consulted from a callback or an
   * effect (the embed's state report, the capture flow, the go-live waiter), all
   * of which run after this effect has.
   *
   * Keyed on the camera, so it fires exactly when the block above does.
   */
  useEffect(() => {
    // The fallback path for a page too old to take the instant with the swap:
    // the seek is re-applied when the rebuilt surface reports its first state.
    pendingInitialSeek.current = embedInitialSeek ?? null
    if (entryAtRef.current?.deviceId !== deviceId) entryAtRef.current = null
    recordedSessionMountedRef.current = false
    liveHeldRef.current = false
    audioApplied.current = false
    qualityApplied.current = false
    skipAudioPreview.current = true

    // A live capture belongs to the session being replaced. The remount used to
    // drop it by destroying the component; now it is dropped on purpose, and
    // said out loud — the same treatment the wall transition already gives it.
    if (capturingRef.current) {
      log.warn('live:lifecycle', 'live capture dropped: the camera was swapped', {
        tags: { deviceId },
      })
      capturingRef.current = false
    }

    // A pending go-live waiter is awaiting the OLD camera reaching the live
    // edge, and nothing will ever answer it now. The remount collected it with
    // the component; with no remount it would hang forever, so it is answered
    // honestly.
    systemPip.abandon()
    // `embedInitialSeek` is deliberately not a dependency: this is the CAMERA's
    // reset, and it reads the seed the block above has already committed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId])
  /**
   * Arriving on a camera's own screen takes that camera out of the overlay.
   *
   * The overlay survives navigation on purpose, so opening camera X full-screen
   * while the overlay shows X left two pictures of one camera on one screen,
   * each paying for its own media session. The decision is
   * `resolveOnDemandOnFocus` and it lives in `lib/ondemand-player.ts`; this is
   * only the arrival that feeds it.
   *
   * Keyed on the camera and NOT on every render, which is the half that matters:
   * `onSwipeToOverlay` opens the overlay on this very camera and leaves the
   * screen afterwards, and a standing condition would delete its product in the
   * gap between those two halves.
   */
  useEffect(() => {
    focusOnDemandCamera(deviceId)
  }, [deviceId])
  // Stats overlay reads live health from the same handle (polled by the overlay).

  // Two-way audio: a real intercom session. Surfacing the talk error keeps a
  // denied-mic / unsupported-camera failure visible instead of silent.
  const { talking, error: talkError, toggle: onToggleTalk } = useIntercom(deviceId)
  useEffect(() => {
    if (talkError) notice({ title: t('v2.cameraDetail.talk'), message: t(talkErrorKey(talkError)) })
  }, [talkError, t, notice])

  // ONE layout decision, resolved by a pure function (`detail-layout.ts`):
  //   fill  — the picture owns the window (explicit fullscreen, or a phone in
  //           landscape); the timeline rides the compact edge drawer.
  //   wide  — side by side: stream column left, timeline rail right. A wide web
  //           window or a tablet in landscape ONLY (the 2026-08-08 widening to
  //           phones/foldables was reverted on operator feedback).
  //   stack — the portrait column, with the toolbar hoisted above the stream.
  // Every downstream branch reads `layoutMode` (or the two booleans derived
  // from it once, here) instead of recomputing the question.
  //
  // `screenMinSide` is the DEVICE screen's shortest side, and it is what makes
  // "tablet in landscape" a stable answer: the window height is shrunk by every
  // soft keyboard, and deriving tablet-ness from it flipped a motionless
  // landscape tablet out of its rail mid-typing. See `sidebar-rules.ts`.
  const screenMinSide = useScreenMinSide()
  // Same gate the tab navigator uses, so "wide enough for the rail" has one
  // answer app-wide and the detail cannot disagree with the screen it came from.
  const railShown = useShellRailShown()
  const railExpanded = useShellRailStore(selectRailExpanded)
  const layoutInput = {
    width: winWidth,
    height: winHeight,
    screenMinSide,
    isWeb: Platform.OS === 'web',
    fullscreen,
  }
  const layoutMode = resolveDetailLayoutMode(layoutInput)
  const isWideDetail = layoutMode === 'wide'

  // The camera panel's confirm. On a surface with a workspace it WRITES the
  // view and stays put — the operator's "sembra un modal" was never the panel
  // (it takes the timeline body like every other one), it was this callback
  // pushing a whole screen onto a `containedTransparentModal` group. On a phone
  // it still pushes, because a phone has nowhere to draw a view.
  //
  // The store is reached through its ACTION only. A `useWorkspaceStore(s =>
  // s.workspace)` here would re-render the entire theater — the stream slot
  // included — on every add; a zustand action is a stable reference, so the
  // selector runs and nothing renders. That separation is the whole reason
  // `BelowStreamArea` exists as its own component.
  const setWorkspaceMembers = useWorkspaceStore((s) => s.setMembers)
  const clearWorkspace = useWorkspaceStore((s) => s.clear)

  // The ONE piece of workspace STATE this screen reads, and the exception the
  // paragraph above allows for: the timeline aggregates the view, so the view's
  // membership has to reach it, and no component below can supply it (the
  // timeline is a sibling of `BelowStreamArea`, not its parent).
  //
  // The blast radius is bounded by the selector rather than by a wrapper: every
  // reducer in `workspace.ts` returns the SAME `members` array when membership
  // did not change — a cell resize, a primary change and a no-op add all keep
  // it — so this subscription re-renders the theater only when the answer to
  // "which cameras does the timeline read" actually moved. That is a render the
  // feature is FOR, and a render is not a remount: the player keeps its one
  // parent and its session (`stream-slot.ts`).
  const workspaceMembers = useWorkspaceStore((s) => s.workspace.members)
  // The wall bar's session tier pick, if any — read here only for the
  // timeline's quality chip, which states the wall while it is up.
  const wallQualityPick = useWorkspaceStore((s) => s.wallOptions.quality)
  const setWallOptions = useWorkspaceStore((s) => s.setWallOptions)
  const onWallQualityChange = useCallback(
    (q: StreamQuality) => setWallOptions({ quality: q }),
    [setWallOptions],
  )
  // ONE list: the timeline's scope AND the wall's cells, picture first. They
  // were two derivations until the picture became a cell, and the gate that
  // decided whether to draw a wall counted the wrong one (`workspace-grid.ts`).
  const onScreenIds = useMemo(
    () => workspaceOnScreenCameras(workspaceMembers, deviceId),
    [workspaceMembers, deviceId],
  )

  // Picture or wall — the ONE decision, made here because it decides two things
  // that must never disagree: what goes in the stream slot, and what the reel
  // below it becomes. `BelowStreamArea` is handed the answer rather than
  // recomputing it.
  const wallShowing = shouldShowWorkspaceGrid(layoutMode, workspaceMembers, deviceId)
  // The ONE "back" (`wall-back.ts`): the wall collapses first, the camera is
  // left on the next press. Read through a ref so the callbacks that hold it
  // (gesture tree, toolbar) keep one identity while the wall comes and goes.
  const wallShowingRef = useRef(wallShowing)
  useLayoutEffect(() => {
    wallShowingRef.current = wallShowing
  }, [wallShowing])


  // A live capture cannot survive the transition: the wall replaces the
  // `<LiveView>` the blob is being written by, in the same commit, so there is
  // no frame in which to flush it. Reset the flags and SAY SO — a recording
  // that silently stops is the one failure worse than a refused one.
  useEffect(() => {
    if (!wallShowing || !capturingRef.current) return
    capturingRef.current = false
    setCapturing(false)
    setCaptureStartedAt(null)
    log.warn('live:lifecycle', 'live capture dropped: the picture became a wall', { deviceId })
  }, [wallShowing, deviceId])

  const cameraSelection = cameraSelectionModeFor(layoutMode)
  const onCameraSelection = useCallback(
    (ids: readonly number[]) => {
      // The SAME value the panel armed its button with — one derivation, so a
      // confirm that looked enabled can never resolve to `'none'`.
      const outcome = resolveCameraSelection(cameraSelection, ids)
      switch (outcome.kind) {
        case 'buildView':
          setWorkspaceMembers(outcome.members)
          return
        case 'goTo':
          // The panel is seeded with the view, so unticking everything else
          // leaves the picture's own camera: that is "collapse the wall", not
          // a navigation to where the operator already is.
          if (outcome.deviceId === deviceId) {
            clearWorkspace()
            return
          }
          // Deliberately the SAME callback a row tap uses, not a second
          // `router.replace` — one camera means one verb, in one place.
          onSwitchCamera(outcome.deviceId)
          return
        case 'openGrid':
          router.push(`/grid/adhoc?devices=${serializeAdhocDeviceIds(outcome.deviceIds)}&from=${deviceId}`)
          return
        case 'none':
          return
      }
    },
    [cameraSelection, onSwitchCamera, router, setWorkspaceMembers, clearWorkspace, deviceId],
  )
  const isLandscape = winWidth > winHeight
  const fill = layoutMode === 'fill'
  // The fullscreen PTZ disc and pad. A robot camera is left out: its drive
  // overlay owns the left of the picture, and its "…" already opens the
  // controls panel that carries PTZ.
  const fullscreenPtz = fill && hasPtz && !hasNavigation
  // The dock only exists in `fill`; elsewhere the timeline is on the page.
  const timelineDock: TimelineDock = fill ? dockChoice : 'off'
  const landscapeDrawerOpen = timelineShown(timelineDock)
  const timelineBeside = timelineDock === 'side'
  const toolbarPlacement = toolbarPlacementFor(layoutMode)
  // Purely the layout question again: the playback band carries play/pause
  // wherever it is drawn, and it is now drawn on every surface including the
  // native clips list (D606). The battery short-circuit that used to be here
  // was a workaround for the one surface that withdrew it.
  const showOverlayPlayPause = shouldShowOverlayPlayPause({ fill, landscapeDrawerOpen })

  // Wide-mode sizing. The column is narrower than the window whenever the app
  // sidebar shows, so it is MEASURED — but a measurement on this screen is a
  // long-lived thing: `freezeOnBlur: false` means the screen is never
  // unmounted, so whatever is latched here governs every later navigation and
  // every rotation. `container-width.ts` carries the three ways that went
  // wrong; the rules are (a) refuse a degenerate pass, (b) a measurement
  // expires with the window it was taken in, (c) the unmeasured answer already
  // knows about the rail instead of pretending the column is the whole window.
  const [rootPass, setRootPass] = useState<RootLayoutPass | null>(null)
  const onRootLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout
      if (!isUsableMeasurement(width)) return
      setRootPass((prev) =>
        prev !== null &&
        prev.width === width &&
        prev.height === height &&
        prev.windowWidth === winWidth &&
        prev.windowHeight === winHeight
          ? prev
          : { width, height, windowWidth: winWidth, windowHeight: winHeight },
      )
    },
    [winWidth, winHeight],
  )
  // Stamped at RENDER, against the viewport held now (`stampRootLayout`): a
  // layout pass that beat the viewport hook to a rotation is adopted once the
  // viewport catches up instead of being refused for good (planning#748).
  const measuredWidth = useMemo(
    () => stampRootLayout(rootPass, { width: winWidth, height: winHeight }),
    [rootPass, winWidth, winHeight],
  )
  const shellRail = useMemo(
    () => ({ visible: railShown && !fill, insetLeft: insets.left, expanded: railExpanded }),
    [railShown, fill, insets.left, railExpanded],
  )
  const containerWidth = resolveContainerWidth({
    measured: measuredWidth,
    windowWidth: winWidth,
    shellRail,
  })
  useShellImmersive(fill)
  // The frame's title-less top bar sits above the column (fill is immersive: no bar). The
  // column below it is sized from what REMAINS of the window, so nothing under the picture is
  // squeezed by an amount nobody subtracted. See `detailFrameTop`.
  const barDrawn = useContext(TopInsetSpentContext)
  const topInset = useScreenTopInset()
  const frameTop = detailFrameTop({ fill, barDrawn, insetTop: insets.top, railShown })
  const columnHeight = Math.max(0, winHeight - (isWideDetail ? frameTop : 0))
  const wideSizes = useMemo(
    () => computeWideDetailSizes({ containerWidth, viewportHeight: columnHeight }),
    [containerWidth, columnHeight],
  )

  // ── The layout decision, on the record (`theater:layout`) ─────────────────
  // ONE line per DECISION CHANGE, never one per render: the payload's signature
  // is compared with the last one emitted and only a TRANSITION writes — a
  // rotation, a Split View drag, the rail appearing, a measurement being
  // accepted or expiring. `detailLayoutTraceSignature` carries the full account
  // of why that bound holds; a stationary tablet writes one line and goes quiet,
  // while this component re-renders on every playhead tick.
  //
  // `info` on a scope that is in `ALWAYS_SHIP_SCOPES` (`lib/logger.ts`). The
  // `theater` geometry line below is `debug`, and every report of "in landscape
  // la timeline va sotto" has arrived with debug mode OFF — so the numbers that
  // decide this have never once left a device. The payload is raw inputs only:
  // window, device screen, BOTH thresholds (the 768 tablet gate and the 1180
  // rail gate, which have been confused for each other), the side-nav footprint
  // being subtracted, the resulting column width, and whether that width was
  // measured or derived.
  const layoutTrace = buildDetailLayoutTrace({
    deviceId,
    layout: layoutInput,
    viewport: viewportReadout,
    shellRail,
    measured: measuredWidth,
    containerWidth,
    railWidth: wideSizes.railWidth,
    mode: layoutMode,
  })
  const layoutTraceSig = detailLayoutTraceSignature(layoutTrace)
  const lastLayoutTraceSig = useRef<string | null>(null)
  useEffect(() => {
    if (lastLayoutTraceSig.current === layoutTraceSig) return
    lastLayoutTraceSig.current = layoutTraceSig
    log.info(DETAIL_LAYOUT_SCOPE, 'layout decision', layoutTrace)
  }, [layoutTraceSig, layoutTrace])

  // Geometry diagnostic. In landscape the operator sees the picture parked in
  // the top-left at 430x243pt while the drawer's toggle sits correctly on the
  // true right edge — two parts of the same tree disagreeing about the window.
  //
  // 430 is BOTH the portrait width and the landscape height on the device this
  // was reported from, so no amount of reading tells the two explanations apart:
  //  - the screen still holds PORTRAIT dimensions (winWidth 430) while the
  //    overlay has landscape ones, or
  //  - the dimensions are right and something downstream sized a box from
  //    `winHeight`.
  // These two lines separate them on the first rotation.
  useEffect(() => {
    log.debug('theater', 'detail geometry', {
      deviceId,
      winWidth,
      winHeight,
      // The device screen next to the window: when they disagree by more than a
      // status bar, something (a keyboard, a split view) is eating the window,
      // and that used to be enough to change the layout.
      screenMinSide: screenMinSide ?? -1,
      isLandscape,
      layoutMode,
      toolbarPlacement,
      fullscreen,
      containerWidth,
      // Separated from the resolved width on purpose: when the two disagree,
      // the measurement was refused (degenerate, or taken in another window)
      // and THAT is the answer to "why is the rail the wrong width".
      measuredWidth: measuredWidth?.width ?? -1,
      railWidth: wideSizes.railWidth,
      defaultHeight: Math.round((winWidth * 9) / 16),
    })
  }, [
    deviceId, winWidth, winHeight, screenMinSide, isLandscape, layoutMode, toolbarPlacement,
    fullscreen, containerWidth, measuredWidth, wideSizes.railWidth,
  ])

  // The operator's standing report — "la timeline va sotto in landscape" — is
  // this exact state, and the screen has never left a trace of it. On a tablet
  // the stack is only reachable through a window that is NOT landscape, so the
  // pair (window, device screen) is the whole answer: a portrait window on a
  // landscape device is Split View / Stage Manager or an orientation that did
  // not follow, and neither is a width problem. At `warn`, because every report
  // so far arrived with debug mode off.
  // A per-camera panel cannot outlive the SURFACE IT WAS OPENED FROM, and there
  // are two of them: a reel card's action bar, and a wall cell's own menu. The
  // question is therefore "is either still on screen", never "is this `wide`" —
  // reading the reel's predicate here would strand a cell panel on a phone,
  // where the wall exists and the reel never has. Cleared in render, the same
  // way the landscape drawer is cleared above — not from an effect, which would
  // paint the orphan once before removing it.
  if (!shouldShowCameraShelf(layoutMode) && !wallShowing && cellPanel !== null) {
    setCellPanel(null)
  }

  const portraitStackOnTablet = isUnexpectedPortraitStack(layoutInput, layoutMode)
  useEffect(() => {
    if (!portraitStackOnTablet) return
    // A window of 834x1194 that equals the device screen reads identically for
    // the two opposite diagnoses: an iPad genuinely held in portrait (the
    // stack is correct, and the operator asked for it on 2026-08-08), and an
    // iPad held in LANDSCAPE that the app believes is portrait. The lock was
    // the first candidate for the second case, and it is asked here; the
    // 2026-09-10 report answered `orientationLock: 0, orientation: 1` — no
    // lock, and expo's orientation agreeing with the stale `Dimensions`. What
    // separated the two cases was the ROOT's own width (1122 = landscape) next
    // to `winWidth: 834`, which is why the raw viewport pair is on this line
    // now. One async call, on a branch that only runs when the suspicion is
    // already true.
    let cancelled = false
    const report = async (): Promise<void> => {
      let lock = -1
      let orientation = -1
      if (Platform.OS !== 'web') {
        try {
          lock = await ScreenOrientation.getOrientationLockAsync()
          orientation = await ScreenOrientation.getOrientationAsync()
        } catch {
          // A device that will not answer keeps the -1 sentinels; the line
          // still ships, and "unknown" is the truth about it.
        }
      }
      if (cancelled) return
      log.warn('theater', 'tablet resolved to the portrait stack', {
        deviceId,
        winWidth,
        winHeight,
        // The two raw sources next to the resolved pair: the 2026-09-10 report
        // was `Dimensions` saying portrait inside a landscape view tree, and
        // this line could not show it because it carried only one of them.
        viewportSource: viewportReadout.source,
        dimWidth: viewportReadout.dimWidth,
        dimHeight: viewportReadout.dimHeight,
        frameWidth: viewportReadout.frameWidth,
        frameHeight: viewportReadout.frameHeight,
        screenMinSide: screenMinSide ?? -1,
        isWeb: Platform.OS === 'web',
        orientationLock: lock,
        orientation,
      })
    }
    void report()
    return () => {
      cancelled = true
    }
  }, [portraitStackOnTablet, deviceId, winWidth, winHeight, screenMinSide, viewportReadout])

  // --- Stream-box height ----------------------------------------------------
  // Grows with the pinch: scale 1→HEIGHT_GROW_SCALE interpolates the box from
  // 16:9 up to MAX_HEIGHT_FRACTION of the page (UI thread). As the box passes
  // 16:9 the video (cover) crops its side edges — geometric tradeoff of a
  // bigger view on a 16:9 source.
  const defaultHeight = useMemo(() => (winWidth * 9) / 16, [winWidth])
  const maxHeight = useMemo(() => winHeight * MAX_HEIGHT_FRACTION, [winHeight])

  // ── The portrait column split ────────────────────────────────────────────
  // The one place the picture/wall box and the timeline's remaining height are
  // decided together (`wall-box.ts`). Only `stack` draws from it — `fill` has
  // no timeline in flow and `wide` has the rail — but it is resolved
  // unconditionally so the transition line below can report the number that
  // was actually in force rather than the one a reader would assume.
  const portraitSplit = resolvePortraitColumnSplit({
    columnHeight: winHeight,
    topInset: frameTop,
    pictureHeight: defaultHeight,
    wallShowing,
  })
  // -1 outside `stack`: the split is a portrait fact, and a plausible number in
  // a shape that does not use it is how a report gets read wrong.
  const portraitTimelineHeight =
    layoutMode === 'stack' ? Math.round(portraitSplit.timelineHeight) : -1

  // ── The single↔wall transition, on the record (`live:lifecycle`) ──────────
  // At `info` on a scope that is in `ALWAYS_SHIP_SCOPES` (`lib/logger.ts`),
  // because every operator report about this screen has arrived with debug mode
  // OFF — a line that only exists in verbose mode has never left a device.
  //
  // The FIRST resolution is logged too, with an empty `before`. A cell's "open"
  // is `router.replace('/camera/<id>')` and the route keys this screen by id, so
  // moving between cameras inside a wall arrives as a fresh mount: without the
  // opening line, the state an operator spent the whole session in would be the
  // one state never written down.
  //
  // A ROTATION with the wall already up writes here too (`wallReshaped`). It is
  // not a surface change in the "picture became a wall" sense — the element is
  // the same one, deliberately (see `wallStage`) — but it IS the wall moving
  // between two different boxes, and in portrait it is the timeline handing
  // over half its height. Without this line the only trace of that would be the
  // `theater:layout` decision, which knows nothing about the wall.
  const wallTraceRef = useRef<WallSurfaceTrace | null>(null)
  useEffect(() => {
    const prev = wallTraceRef.current
    wallTraceRef.current = { wall: wallShowing, mode: layoutMode, devices: onScreenIds }
    const direction = wallTraceDirection(prev, wallShowing, layoutMode)
    if (direction === null) return
    const before = prev?.devices ?? []
    log.info('live:lifecycle', 'theater surface changed', {
      deviceId,
      direction,
      opening: prev === null,
      before,
      beforeCount: before.length,
      after: onScreenIds,
      afterCount: onScreenIds.length,
      // The SHAPE the surface changed in, and — in portrait — the split it
      // changed to. A rotation that changed the surface, and a wall that took
      // half the timeline, are both invisible in a report without these: the
      // same `pictureToWall` line is written on a phone in landscape, a phone
      // in portrait and a tablet, and they are three different layouts.
      layoutMode,
      beforeLayoutMode: prev?.mode ?? 'none',
      portraitTimelineHeight,
    })
  }, [wallShowing, onScreenIds, deviceId, layoutMode, portraitTimelineHeight])


  // ── The picture box's height: ONE rule, three readers ────────────────────
  // The zoom hook clamps against it and folds it into the render transform,
  // and `liveBoxHeight` below sizes the box with it — all from the LIVE pinch
  // scale, so the box grows under the fingers and nothing moves at a release.
  // The player's wrapper never reads it: on iOS the picture is a WKWebView,
  // and while a `transform` on its wrapper is GPU-composited, a change to its
  // FRAME is a WebKit re-layout, an IPC to the content process and a `fit()`
  // into the page. A wrapper sized from the pinch made every frame of the
  // gesture a frame change (the "scattoso"; the July log localised it to
  // "portrait with the growing panel, never landscape"), and a box animated
  // AFTER the release on the committed scale (1.0.478) kept the picture moving
  // once the fingers had lifted ("continua a ritornare in avanti").
  //
  // A worklet: the gesture handlers call it on the UI thread, every frame.
  const pinchExpandsHeight = settings.stream.pinchExpandsHeight
  const wideStreamW = wideSizes.streamWidth
  const wideStreamH = wideSizes.streamHeight
  //
  // The rule's inputs live in ONE shared value and the callback below reads it,
  // so `zoomBoxHeightFor` is the same function for the life of the screen. As a
  // `useCallback` over six values, any of them moving (the safe-area frame
  // jittering `maxHeight`, a settings flip) minted a new rule, which rebuilt the
  // pinch and the whole gesture tree in the middle of a pinch. Scale 1→
  // HEIGHT_GROW_SCALE grows the box from 16:9 up to MAX_HEIGHT_FRACTION of the
  // page (`zoom-box.ts`).
  const zoomBoxParams = useMemo<ZoomBoxParams>(
    () => ({
      fill,
      winHeight,
      isWideDetail,
      wideStreamH,
      pinchExpandsHeight,
      defaultHeight,
      maxHeight,
      growScale: HEIGHT_GROW_SCALE,
    }),
    [fill, winHeight, isWideDetail, wideStreamH, pinchExpandsHeight, defaultHeight, maxHeight],
  )
  const zoomBoxShared = useSharedValue<ZoomBoxParams>(zoomBoxParams)
  useLayoutEffect(() => {
    zoomBoxShared.set(zoomBoxParams)
  }, [zoomBoxParams, zoomBoxShared])
  const zoomBoxHeightFor = useCallback(
    (scale: number): number => {
      'worklet'
      return zoomBoxHeight(scale, zoomBoxShared.value)
    },
    [zoomBoxShared],
  )

  // Pinch + pan zoom. The screen owns tap/double-tap/one-finger-fling and
  // composes them simultaneously with the hook's gesture. The wrapper's fit
  // decides the pan bounds. Fill / wide put the video in an absolute-fill where
  // it letterboxes (`contain`); the mobile stacked box uses `coverLayoutStyle`,
  // where it overflows and is cropped (`cover`). Passing the wrong one shrank
  // the reachable travel to a quarter in portrait. The viewport is the box
  // above, never a measurement: the hook's own `onLayout` did not fire when
  // the box was resized by a reanimated style (measured — 420 ms into a
  // rotation the transform was still 1.71x), and a JS-side "write the layout,
  // then settle against it" read the PREVIOUS layout, because a shared value
  // set from JS is scheduled while a read is synchronous.
  // The trace rides on debug mode — the switch the operator already flips to
  // send `debug` lines to the hub (`LoggerBridge`). Off, the handlers take a
  // dead branch and nothing is buffered.
  const zoomTraceOn = useDeviceSettingsStore((s) => s.settings.debugMode)
  const zoom = useStreamZoom({
    fit: fill || isWideDetail ? 'contain' : 'cover',
    viewport: { width: isWideDetail ? wideStreamW : winWidth, heightFor: zoomBoxHeightFor },
    trace: zoomTraceOn,
  })

  // Drop the zoom the instant the window changes shape.
  //
  // This lives HERE, not in the zoom hook, because a React effect on the window
  // dimensions is the only signal that reliably fires: the hook's own
  // `onLayout` does not run when the box above it is resized by a reanimated
  // style, and the measurement proved it — 420 ms into a rotation the transform
  // was still 1.71x.
  //
  // Two things depend on it. The retained pan was clamped against the OLD box,
  // so carried over it parks the picture off-centre. And every `measure()`
  // taken BENEATH this transform comes back multiplied by it — which is how the
  // embedded player was told to become 1279pt wide on a 932pt screen, resized
  // its video past the surface, and stalled the stream for seconds.
  //
  // Only a REAL change of the box does it: an orientation flip or a move of at
  // least `VIEWPORT_CHANGE_MIN_PT`. The window comes from the safe-area frame,
  // and a system bar or the home indicator moving it by a few tens of points
  // threw the operator's zoom away mid-pinch (`viewport-change.ts`). The
  // reference only advances when a change is accepted, so slow drift still adds up.
  const snapZoom = zoom.snapZoom
  const reclampZoom = zoom.reclampZoom
  const snappedWindow = useRef<WindowSize>({ width: winWidth, height: winHeight })
  useEffect(() => {
    const prev = snappedWindow.current
    const change = classifyViewportChange(prev, { width: winWidth, height: winHeight })
    if (change === 'none') {
      if (zoomTraceOn && (prev.width !== winWidth || prev.height !== winHeight)) {
        log.debug('live:zoom', 'zoom snap skipped — viewport jitter', {
          oldW: Math.round(prev.width),
          oldH: Math.round(prev.height),
          newW: Math.round(winWidth),
          newH: Math.round(winHeight),
        })
      }
      // The zoom stays, but its pan was clamped against the old box.
      if (prev.width !== winWidth || prev.height !== winHeight) reclampZoom()
      return
    }
    snappedWindow.current = { width: winWidth, height: winHeight }
    // A RESIZE (a browser toolbar collapsing, a window drag, a split view) is
    // the same picture in a different box: the zoom stays and only its pan is
    // re-clamped. Only an orientation flip invalidates the pan outright.
    if (change === 'resize') {
      reclampZoom()
      return
    }
    snapZoom(
      `viewport ${change} ${Math.round(prev.width)}x${Math.round(prev.height)}→${Math.round(winWidth)}x${Math.round(winHeight)}`,
    )
  }, [winWidth, winHeight, snapZoom, reclampZoom, zoomTraceOn])

  // Reset zoom (scale + pan) on every fill transition — entering/leaving
  // landscape or fullscreen. Without this the pinch scale + pan offset measured
  // for the OLD viewport survive the rotation: returning to portrait the stream
  // box stays "grown" (the timeline-shrink stays engaged) and the video looks
  // zoomed/panned. `resetZoom` is a stable callback so this fires only on flip.
  const resetZoom = zoom.resetZoom
  const lastFill = useRef(fill)
  useEffect(() => {
    if (lastFill.current === fill) return
    lastFill.current = fill
    resetZoom(`fill flip → ${fill ? 'fill' : 'stacked'}`)
  }, [fill, resetZoom])

  // A zoom does not outlive the camera it was applied to.
  //
  // This screen deliberately stays MOUNTED when you leave it (`freezeOnBlur:
  // false`, so pressing Cameras returns to the camera you never closed), and
  // the zoom transform lives in shared values on the same component. Until
  // 2026-09-21 nothing reset it on exit: a pinch left committed survived for
  // the whole life of the app process, so an operator came back to a camera
  // that looked broken — zoomed and cropped with no visible way out, since the
  // double-tap ladder is discovered by nobody. The only exits were a rotation
  // or four taps.
  //
  // Keyed on the camera rather than on focus: switching camera is exactly when
  // a retained pan is meaningless, and it fires on the way IN, which also
  // covers the return to a screen that was left zoomed.
  //
  // Keyed on `deviceId` ONLY: `snapZoom` is rebuilt whenever the zoom box
  // changes height, and an effect on `[deviceId, snapZoom]` wiped the zoom
  // after every pan that resized the stream (2026-11-13, `useRunOnKeyChange`).
  useRunOnKeyChange(deviceId, () => snapZoom('camera change'))

  // The fling does not CLOSE the camera and it does not LEAVE it either: it
  // asks for system PiP exactly as the PiP disc does, and the screen stays.
  //
  // It used to navigate back once PiP was confirmed, and that was the defect
  // the operator reported as "the window comes up and dies" (v1.0.412). The
  // measurement is on record (the parking guard spec, 2026-09-01): a
  // WKWebView that is not visible — gone from the tree or parked off screen —
  // is throttled by WebKit within seconds and the PiP window closes with its
  // video. The PiP that lives is the one whose page stays on screen.
  //
  // "And put the app in the background" is not something iOS lets an app do
  // to itself; the operator presses Home, and from there the window belongs to
  // the system. Whether the MediaStream keeps rendering in PiP once the app is
  // backgrounded is the open question for the device: read `live:pip`
  // (presentation mode changes) against `live:lifecycle` (player torn down).
  const onLeave = useMemo(
    () =>
      createLeave({
        wallShowing: () => wallShowingRef.current,
        collapseWall: clearWorkspace,
        leaveCamera: () => backToCameras(router, forgetLastCamera),
      }),
    [clearWorkspace, router, forgetLastCamera],
  )
  useCollapseWallOnBack(wallShowing, onLeave)

  /** One-finger fling: back — collapses the wall first, else leaves the camera. */
  const onSwipeBack = useCallback((): void => {
    onLeave()
  }, [onLeave])

  /**
   * Two-finger fling: hand THIS camera to the on-demand overlay at the instant
   * on screen, then leave. `resolveReelInstant` turns the machine's live edge
   * (`activeEpoch === null`) into `'live'`, so a live stream opens live — the
   * same rule the reel cards use.
   *
   * Leaving goes through `backToCameras`, never a bare pop: back from a camera
   * always lands on the cameras tab, and a bare pop is a no-op on a cold start
   * and leaves a grid mounted underneath with WebRTC still running. That rule
   * has its own guard, and it caught this on the first run — including, on the
   * second, the literal spelling inside this very comment.
   *
   * The overlay outlives the route change by construction, which is what makes
   * "overlay e vai indietro" one gesture instead of two.
   */
  // Read through a ref: a dependency on `playback.state` rebuilt the whole
  // gesture tree on every playback state change, reconfiguring native handlers
  // in the middle of a pinch.
  const playbackStateRef = useRef(playback.state)
  useLayoutEffect(() => {
    playbackStateRef.current = playback.state
  }, [playback.state])
  const onSwipeToOverlay = useCallback((): void => {
    noteLiveOpen(deviceId, 'overlay')
    openOnDemandPlayer({
      deviceId,
      atMs: resolveReelInstant(selectActiveEpoch(playbackStateRef.current)),
    })
    log.info('live:ondemand', 'swipe → on-demand overlay', { deviceId })
    backToCameras(router, forgetLastCamera)
  }, [deviceId, router, forgetLastCamera])

  // The fling-to-PiP handler is GONE (2026-09-13). The PiP disc on the toolbar
  // is the one way to ask, and it is the only one that can work: PiP started
  // without a user interaction is refused by WebKit, so an automatism has
  // nothing to offer here (`camera-detail/pip-handoff.ts` carries the device
  // trace and Apple's rule).
  //
  // Its absence is guarded by source text, so do not name the removed handler
  // here — the guard cannot tell a comment from a call, and it is right not to.

  // #1214 probe: begin/finalize of each recogniser, only within 30 s of a PiP
  // return, so a recogniser stuck in BEGAN since the PiP tap shows in the log.
  const probeGesture = useCallback(
    (name: string, phase: 'begin' | 'finalize', state: number): void => {
      if (phase === 'begin') noteGestureBegin()
      const now = Date.now()
      if (!inPipReturnWindow(now)) return
      log.info('live:pip', 'gesture ' + phase, { tags: { deviceId }, gesture: name, state })
    },
    [deviceId],
  )

  const videoGesture = useMemo(() => {
    // Single tap → toggle controls; double tap → zoom (Exclusive so a double
    // never also fires a single).
    const singleTap = Gesture.Tap()
      .numberOfTaps(1)
      .onBegin((e) => runOnJS(probeGesture)('singleTap', 'begin', e.state))
      .onFinalize((e) => runOnJS(probeGesture)('singleTap', 'finalize', e.state))
      .onEnd(() => {
        runOnJS(onToggleControls)()
      })
    // Double tap, classic gallery (operator, 2026-11-08): from the whole
    // picture it zooms to full zoom centred on the TAP; from any other scale it
    // returns to the whole picture.
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .onBegin((e) => runOnJS(probeGesture)('doubleTap', 'begin', e.state))
      .onFinalize((e) => runOnJS(probeGesture)('doubleTap', 'finalize', e.state))
      .maxDistance(DOUBLE_TAP_MAX_DISTANCE)
      .maxDelay(DOUBLE_TAP_MAX_DELAY_MS)
      .onEnd((e) => {
        // A worklet: every input of the step lives on the UI thread, and the
        // JS thread it used to hop through re-renders on every playhead tick.
        zoom.doubleTapZoomAt(e.x, e.y)
      })
    const taps = Gesture.Exclusive(doubleTap, singleTap)
    // ONE-finger downward fling → leave the screen. Nothing else: the operator
    // removed the finger-PiP, so this is the plain back affordance.
    const swipeToBack = Gesture.Pan()
      .onBegin((e) => runOnJS(probeGesture)('swipeToBack', 'begin', e.state))
      .onFinalize((e) => runOnJS(probeGesture)('swipeToBack', 'finalize', e.state))
      .minPointers(BACK_SWIPE_POINTERS)
      .maxPointers(BACK_SWIPE_POINTERS)
      .activeOffsetY(40)
      .failOffsetX([-32, 32])
      .onEnd((e) => {
        const input = {
          translationY: e.translationY,
          velocityY: e.velocityY,
          zoomScale: zoom.scale.value,
          pinchSeen: zoom.touchSequence.value.pinchSeen,
          maxTouches: zoom.touchSequence.value.maxTouches,
        }
        const refusal = swipeRefusal(input, 'back')
        if (refusal !== null) {
          zoom.traceEvent('zoom swipe-back refused', { reason: refusal, maxTouches: input.maxTouches })
          return
        }
        if (shouldGoBackOnSwipe(input)) {
          runOnJS(onSwipeBack)()
        }
      })
    // TWO-finger downward fling → this camera continues in the on-demand
    // overlay and the screen goes back. The overlay survives navigation, which
    // is what makes "overlay e torna indietro" one gesture instead of two.
    const swipeToOverlay = Gesture.Pan()
      .onBegin((e) => runOnJS(probeGesture)('swipeToOverlay', 'begin', e.state))
      .onFinalize((e) => runOnJS(probeGesture)('swipeToOverlay', 'finalize', e.state))
      .minPointers(OVERLAY_SWIPE_POINTERS)
      .maxPointers(OVERLAY_SWIPE_POINTERS)
      .activeOffsetY(40)
      .failOffsetX([-32, 32])
      .onEnd((e) => {
        const input = {
          translationY: e.translationY,
          velocityY: e.velocityY,
          zoomScale: zoom.scale.value,
          pinchSeen: zoom.touchSequence.value.pinchSeen,
          maxTouches: zoom.touchSequence.value.maxTouches,
        }
        const refusal = swipeRefusal(input, 'overlay')
        if (refusal !== null) {
          zoom.traceEvent('zoom swipe-overlay refused', { reason: refusal, maxTouches: input.maxTouches })
          return
        }
        if (shouldOpenOverlayOnSwipe(input)) {
          runOnJS(onSwipeToOverlay)()
        }
      })
    // Everything runs simultaneously: pinch+pan (zoom), the tap pair, both flings.
    return Gesture.Simultaneous(zoom.composeWith(swipeToOverlay), swipeToBack, taps)
  }, [zoom, onToggleControls, onSwipeBack, onSwipeToOverlay, probeGesture])

  // Debug: the tree is meant to be rebuilt almost never. A rebuild in the
  // middle of a pinch is the thing this line exists to catch.
  useEffect(() => {
    if (zoomTraceOn) log.debug('live:zoom', 'video gesture tree rebuilt', { scale: zoom.scale.value })
  }, [videoGesture, zoomTraceOn, zoom])

  // Pinch-driven height grow is OPT-IN (Settings → Stream, default off). When
  // off, the box stays a clean 16:9 (whole frame, no bars, no crop). When on,
  // it follows the LIVE pinch scale under the fingers — analytically, no
  // animation of its own — cropping the side edges past 16:9. The rule itself
  // is `zoomBoxHeightFor`, shared with the zoom hook.
  const liveBoxHeight = useDerivedValue(() => {
    // FILL wins over everything. Reanimated does not reset a property that
    // merely disappears between renders, so "just don't apply the animated
    // style in fill mode" leaves the last portrait height STUCK on the shared
    // Animated.View — the box keeps 242pt (= 430/16*9, the portrait 16:9
    // height) in landscape and the screen background shows through below it.
    // That exact failure was documented here, mitigated by omission, and came
    // back the moment an operator pinched before rotating. The style is now
    // ALWAYS applied and carries the fill height itself.
    return zoomBoxHeightFor(zoom.scale.value)
  }, [zoomBoxHeightFor, zoom.scale])

  // Trace: the height the box is ACTUALLY given, frame by frame, into the same
  // trace as the gesture — the follow-through after a release is the part the
  // hook cannot see on its own.
  const traceBox = zoom.traceBox
  useAnimatedReaction(
    () => liveBoxHeight.value,
    (h, prev) => {
      if (zoomTraceOn && prev !== null && h !== prev) traceBox(h)
    },
    [zoomTraceOn, traceBox],
  )

  // Always returns the SAME property (`height`), and is always APPLIED (see the
  // JSX and `liveBoxHeight` above): reanimated does not reset a property that
  // merely disappears between frames, so a style that flipped between `{flex:1}`
  // and `{height}` left a stale `height` stuck on the view — in landscape the box
  // stayed 242px tall (the portrait height) instead of filling, leaving a white
  // band below (the "rettangolone bianco") and a stuck zoom on return.
  const boxAnimStyle = useAnimatedStyle(() => ({ height: liveBoxHeight.value }))

  // BESIDE the stream: the picture's box gives up the timeline column's width
  // (0 → 1 over the sheet duration; Reduce Motion jumps). Applied to the OUTER
  // box (its right edge, so every overlay laid over it — discs, name tag,
  // gestures — follows) and to the cover that sizes the player, from the one
  // shared value so the two can never disagree. The player keeps its aspect
  // (`contain`) inside the narrower box.
  const sideReduced = useReducedMotion()
  const sideProgress = useSharedValue(timelineBeside ? 1 : 0)
  useEffect(() => {
    sideProgress.set(timingTo(timelineBeside ? 1 : 0, MOTION.sheet.ms, sideReduced))
  }, [timelineBeside, sideProgress, sideReduced])
  const sideReserve = sideTimelineWidth(winWidth)
  // ALWAYS applied, same property: `right` is a no-op on the in-flow boxes of
  // the other layouts (relative offset 0), and a vanished animated property
  // would stay stuck (see `coverLayoutStyle`).
  const boxSideStyle = useAnimatedStyle(() => ({
    right: fill ? sideProgress.get() * sideReserve : 0,
  }), [fill, sideReserve])

  // The player's WRAPPER: a constant per layout mode, never the animated box.
  // Fill takes the window (less the side drawer's share), wide the rail box, the
  // stacked box the 16:9 box at rest (`defaultHeight`) whether or not the pinch
  // may grow the box — the growth is folded into `zoom.videoStyle` (see
  // `zoomBoxHeightFor`), so the WKWebView underneath keeps one frame for the
  // life of the layout mode. A stream that is not 16:9 is letterboxed inside it
  // by the player, so the box overlays map onto the picture, not the wrapper
  // (`picture-box.ts`).
  //
  // The SIZE comes from React, on a PLAIN `View` (`coverLayoutStyle`). It used
  // to come from a Reanimated worklet capturing winWidth/winHeight; after a
  // rotation React had the new window and the worklet's write sat deferred
  // until a touch flushed it, so the player kept the old size ("half black
  // until tapped", #700). The `Animated.View` inside carries ONLY the zoom
  // transform — a property that never has to agree with the layout.
  const coverLayoutStyle = useMemo<ViewStyle>(() => {
    if (fill) {
      return {
        position: 'absolute',
        top: 0,
        left: 0,
        // 100% of the outer box, whose `right` the side drawer animates: the
        // cover follows the drawer frame by frame instead of stepping.
        width: '100%',
        height: winHeight,
      }
    }
    if (isWideDetail) {
      return { position: 'absolute', top: 0, left: 0, width: wideStreamW, height: wideStreamH }
    }
    return { position: 'absolute', top: 0, left: 0, width: winWidth, height: defaultHeight }
  }, [winWidth, winHeight, fill, isWideDetail, wideStreamW, wideStreamH, defaultHeight])

  // Rotation trail (planning#700): one line per stage per window change — the
  // window React received, the wrapper size it computed, and (below, on the
  // wrapper's `onLayout`) the layout actually applied. The embed's own stages
  // (`live:rotation`) follow in `LiveViewWebView`. Not per frame: it fires on a
  // change of the two window sides only.
  const lastLoggedWindow = useRef<WindowSize | null>(null)
  useEffect(() => {
    const prev = lastLoggedWindow.current
    lastLoggedWindow.current = { width: winWidth, height: winHeight }
    if (prev === null) return
    if (prev.width === winWidth && prev.height === winHeight) return // layout-mode-only change, not a rotation
    log.info('live:rotation', 'window changed', {
      tags: { deviceId },
      oldW: Math.round(prev.width),
      oldH: Math.round(prev.height),
      newW: Math.round(winWidth),
      newH: Math.round(winHeight),
      orientation: winWidth > winHeight ? 'landscape' : 'portrait',
      layoutMode,
      fill,
    })
  }, [winWidth, winHeight, deviceId, layoutMode, fill])
  const onCoverLayout = useCallback(
    (e: LayoutChangeEvent): void => {
      log.info('live:rotation', 'wrapper layout applied', {
        tags: { deviceId },
        w: Math.round(e.nativeEvent.layout.width),
        h: Math.round(e.nativeEvent.layout.height),
      })
    },
    [deviceId],
  )

  // No `panelTopOffset` any more. Every panel this screen used to anchor is a
  // panel of the TIMELINE, laid out by its column — so nothing derives a
  // position from the animated video-box height, and no branch has to say what
  // that height means on the wide rail.

  // A touch browser that cannot force landscape gets NO fullscreen button —
  // the native button's promise is landscape, and an iPhone has no fullscreen
  // API at all (`decideWebFullscreenMode`). Native always offers it.
  const fullscreenOffered = fullscreenToggleShown({
    platformOffered: fullscreenPlatformOffered,
    fullscreen,
    layoutMode,
  })

  // Orientation: manual fullscreen LOCKS landscape. Otherwise we UNLOCK so the
  // page follows the phone's physical orientation — rotating to landscape makes
  // `isLandscape` true and the stream fills the screen (auto-rotate). On unmount
  // we unlock so we never strand another screen in a forced orientation.
  //
  // The toggle itself (`onToggleFullscreen`) is `useStreamFullscreen`'s: the
  // browser API only where it EXISTS (iPhone Safari has none, so the app's own
  // `fill` is its fullscreen), mirrored back so Esc keeps the flag in sync.
  //
  // Re-asserted on every FOCUS, not just on a `fullscreen` change: this screen
  // stays mounted under a pushed route (`freezeOnBlur: false`), and
  // `lockAsync` is app-wide — so a route on top could leave a lock behind that
  // nothing here ever re-ran to undo. See `use-theater-orientation.ts`.
  useTheaterOrientation(fullscreen, { screenMinSide })

  // The screen-owned snapshot capture went with the timebar's capture menu on
  // 2026-09-02 (`TimelineToolbarInline`): it was that button's only caller, and
  // a screen holding a capture nothing can trigger is the leftover that reads
  // as a working feature. `git show 27d0d98` has it, `buildSnapshotMediaUrl`
  // and all.

  // Playback status chip (LIVE vs the playhead clock) + Go-Live affordance,
  // derived purely from the machine state (a pure selector). GO_LIVE resets the
  // machine to live+null-playhead and the sink remounts the player; there is no
  // stray-report race (POSITION_REPORT is ignored while `mode === 'live'`).
  const status = selectPlaybackStatus(playback.state)
  // LIVE-only overlay gate: motion highlight border, the live motion badge, and
  // the detection bounding boxes are meaningful ONLY on the live edge — they
  // describe what the camera sees RIGHT NOW. During recorded playback, scrubbing,
  // or a paused-seek (mode ≠ 'live', or a live pause on a frozen poster) the
  // frame under them is historical, so drawing live boxes/flash over it is wrong.
  // Mirrors the OccupancyBadge gate (`status.isLive && !paused`).
  const liveOverlaysVisible = status.isLive && !paused // same rule as `gates.liveOverlays`
  // RECORDED playback: the same overlays, filled from the tracks the hub
  // stored (`PlaybackOverlaySource`). A range the hub no longer holds tracks
  // for answers `unknown` and draws nothing — never "no detections".
  // The frame lives in a store written by `PlaybackOverlayDriver` (the 5 Hz
  // tick re-renders that leaf, not this screen); the screen reads only the
  // slices that change rarely.
  const playbackStore = useMemo(createPlaybackOverlayStore, [])
  const playbackAvailability = usePlaybackSlice(playbackStore, (f) => f.availability, Object.is)
  const playbackMotion = usePlaybackSlice(playbackStore, (f) => f.availability === 'known' && f.motion, Object.is)
  const gates = resolvePlaybackGates({
    isLive: status.isLive,
    paused,
    availability: playbackAvailability,
  })
  const playbackOverlaysVisible = gates.fromPlayback
  // The robot moves only with its monitor open: the drive overlay is drawn
  // over a picture that is PLAYING on the live edge — the player's own report,
  // not a flag of this screen's — never over a poster, a paused edge or a
  // recorded playhead, where a stick would drive nothing.
  const drivePlaying = liveOverlaysVisible && playerStatus.state === 'playing'
  // Live motion poll — only while the live overlays would actually paint.
  // An unconditional `true` kept getStatus ticking during recorded/scrub on
  // the same socket as the feeder. Shared with the grid tile + card.
  const motionActive = useMotionHighlight(deviceId, liveOverlaysVisible)
  const highlightType = playbackOverlaysVisible
    ? playbackMotion && cameraHighlight.motion
      ? 'motion'
      : null
    : detActive
    ? 'detection'
    : audioActive || audioPreview
      ? 'audio'
      : cameraHighlight.motion && motionActive
        ? 'motion'
        : null
  // The WebView embed draws its OWN highlight/boxes; disable them (enabled:false)
  // + zeroed triggers) whenever we're not on the live edge so the embed stops
  // painting live overlays over recorded footage. Re-enabled on go-live.
  // The indicators over the picture are the embed's: the app says WHAT and
  // WHERE (`overlay`), how much of each corner its own controls occupy
  // (`reservedSlots`, measured by `ChromeLayer`), whether they show, and the
  // facts of THIS device the page cannot read (battery, network, locale).
  const overlaySize = useDeviceSettingsStore((s) => s.settings.overlaySize)
  const [reservedSlots, setReservedSlotsState] = useState<ReservedSlotsEmbed>({})
  const setReservedSlots = useCallback(
    (next: ReservedSlotsEmbed) => setReservedSlotsState((prev) => (sameReservedSlots(prev, next) ? prev : next)),
    [],
  )
  const hostBattery = useHostBattery()
  const hostNetwork = useHostNetwork()
  const hostLocale = useDateLocale()
  const tileLabels = useMemo(() => buildTileLabels(t), [t])
  const kindLabels = useEventKindLabels()
  // Zoomed in, the person looks at a detail: nothing is drawn over the picture
  // (planning#1734). `controlsVisible` itself is untouched, so at 1x the page
  // is as it was before the pinch.
  const pictureZoomed = usePictureZoomed(zoom.scale)
  const chromeVisible = controlsVisible && !pictureZoomed
  const overlayBridge = useMemo<OverlayBridge>(
    () => ({
      overlay: singleViewOverlayFor(overlay, deviceId, overlaySize, deviceInfoPosition, {
        cameraNameText: name,
        labels: tileLabels,
        kindLabels,
      }),
      reservedSlots,
      controlsVisible,
      pictureOnly: pictureZoomed,
      // The safe area the app's own chrome keeps clear: what the stack's
      // `edgePad` was, handed to the page that now draws the stack.
      insets: fill
        ? { top: 0, left: insets.left, right: timelineBeside ? 0 : insets.right, bottom: insets.bottom }
        : NO_EMBED_INSETS,
      // Only the LIVE hold: recorded playback gates itself inside the page.
      livePaused: status.isLive && paused,
      deviceInfo: deviceInfoPosition === 'off' ? null : deviceInfoEmbedFor(hostLocale, hostBattery, hostNetwork),
    }),
    [overlay, deviceId, name, tileLabels, kindLabels, overlaySize, deviceInfoPosition, reservedSlots, controlsVisible, pictureZoomed, fill, insets.left, insets.right, insets.bottom, timelineBeside, status.isLive, paused, hostLocale, hostBattery, hostNetwork],
  )
  const activeEmbedHighlight = useMemo<GridHighlightEmbedConfig>(
    () => gateLiveHighlight(embedHighlight, liveOverlaysVisible),
    [embedHighlight, liveOverlaysVisible],
  )
  // What the WALL draws until its bar says otherwise: the primary's documents,
  // ungated — `WorkspaceStage` merges the bar's session choices over them and
  // applies the same live-edge gate (`workspace-wall-options.ts`).
  const wallPrimary = useMemo<WorkspaceWallPrimary>(
    () => ({ highlight: embedHighlight, overlay, deviceInfo: deviceInfoPosition }),
    [embedHighlight, overlay, deviceInfoPosition],
  )

  // ── ONE transport state, TWO affordances ──────────────────────────────────
  // Play/pause is offered both on the video (StreamOverlayControls) and in the
  // timeline's playback bar: in fill mode the timeline sits in a drawer that
  // starts closed, so a transport that existed only there would be unreachable
  // in the default fullscreen view.
  //
  // The duplication must stay in the AFFORDANCE and never reach the state. LIVE
  // pause is a poster teardown; RECORDED pause is a real server rate-0 hold on
  // the same session (frame-step ready) — resolved here, once, and handed to
  // both surfaces. A second `useState` behind either button would let the two
  // disagree about whether the stream is paused, which is a bug with no visible
  // cause. `docked-timeline-chrome.spec` asserts this single binding.
  //
  // A CLIP is paused by the rate whatever the machine says (`clip-transport.ts`):
  // it leaves the machine where it was, so a clip opened from the live edge
  // used to get the LIVE pause — a poster teardown that unmounted the player
  // and the clip with it — and on a held battery camera the bar drew ▶ over a
  // file that was playing, because the live hold reads as paused.
  const pausedByRate =
    resolvePauseAuthority({ mode: playback.state.mode, clipHeld: clipStage.stage.kind === 'clip' }) ===
    'rate'
  const effectivePaused = pausedByRate ? recPaused : paused
  const onToggleEffectivePause = (): void => {
    // Live pause UNMOUNTS the player (poster). Stop the capture first so the
    // blob is flushed while the WebView still exists, then pause, then ask.
    if (capturingRef.current && !pausedByRate) {
      void (async () => {
        const result = await finishLiveCapture()
        onTogglePause()
        if (result) promptKeepLiveClip(result)
      })()
      return
    }
    if (pausedByRate) onToggleRecPause()
    else onTogglePause()
  }
  // Ring the play button wherever it is drawn: a LIVE stream still connecting,
  // or a recorded seek in flight. A PAUSED live surface has no mounted player
  // at all (live pause is teardown, and the battery hold never mounts one), so
  // `playerStatus` sits at its `connecting` initial value forever — gating on
  // `paused` keeps the ring off a transport that is simply stopped.
  // With the wall up there is no `<LiveView>` to report a state, so
  // `playerStatus` is whatever it last was — `connecting` forever on a screen
  // that opened straight into a wall. A play button that rings for ever is a
  // fault the operator cannot clear, so the live branch is the picture's alone.
  //
  // A CLIP on the frame has a wait of its own (`use-clip-stage`, `loading`):
  // the machine is deliberately untouched by a clip, so its branches say
  // nothing about the file being fetched — and on a held battery camera the
  // live branch could never ring, which left a 7.9 s cold fetch with no sign
  // at all (measured 2026-09-22).
  const transportLoading = clipStage.stage.kind === 'clip'
    ? !wallShowing && clipStage.loading
    : isRecorded
      ? playback.state.mode === 'seeking'
      : !wallShowing && !paused && playerStatus.state === 'connecting'
  // The manual half of "auto riprovare in ogni caso": the loop inside the
  // player keeps running either way — this only makes the next attempt now (and
  // resets its budget). It is logged, per camera, inside the player's loop.
  const onRetryStream = useCallback(() => {
    liveRef.current?.retry()
  }, [])
  // The PICTURE's health, handed to the timeline, which reduces it together with
  // the recordings and events loads into its ONE fault slot. The failure used to
  // travel as a bare string that the playback band rendered itself, in its own
  // grammar, beside a second notice for the events query.
  //
  // A RECORDED clip that could not be read counts too: the machine adopts the
  // embed's `error` while in playback, and until now nothing rendered that mode
  // at all — a failed recording looked exactly like a normal one.
  const streamFailed = playerStatus.state === 'error' || playback.state.mode === 'error'
  const playerReason = playerStatus.reason
  const playerState = playerStatus.state
  const offersProtocol = playerState === 'error' && playerStatus.offersProtocol === true
  const streamFaultBinding: TimelineStreamFaultBinding = useMemo(
    () => (wallShowing ? NO_PICTURE_FAULT : {
      failed: streamFailed,
      fetching: playerState === 'connecting',
      // The player's own words when it gave any. Null lets the notice fall back
      // to its generic string — an error with no text reads as a UI glitch
      // rather than as a stream that is down, so SOMETHING is always said.
      reason: playerState === 'error' ? (playerReason ?? null) : null,
      offersProtocol,
      onRetry: onRetryStream,
    }),
    [wallShowing, streamFailed, playerState, playerReason, offersProtocol, onRetryStream],
  )
  // The jog (the device's chosen level, 10 s by default) routes THROUGH the machine (re-arms the seek anchor so the reconcile
  // holds the new position) rather than a raw imperative seek. The jog BASE is
  // the playhead, but during a settling seek the playhead can briefly be null —
  // fall back to the indicator's active epoch (seek preview) so the jog never
  // silently no-ops. Debug logging lets on-device captures show exactly why a
  // jog resolved to null when it does.
  const jogLevelMs = useJogLevelStore((s) => s.levelMs)
  const jog = useCallback(
    (dir: 1 | -1, kind: StepKind) => {
      const press = stepTracer.begin(kind)
      const active = selectActiveEpoch(playback.state)
      const base = jogBaseFor(playback.state.selectionAnchor !== null, playback.state.playhead, active)
      const target = jogTargetBy(base, dir, jogLevelMs)
      const jogData = {
        recPaused,
        playhead: playback.state.playhead,
        active,
        base,
        target,
        mode: playback.state.mode,
        selectionAnchor: playback.state.selectionAnchor,
      }
      log.debug('playback:jog', dir === 1 ? 'jogForward' : 'jogBack', jogData)
      stepLog('press', deviceId, press, jogData)
      if (target == null) {
        stepLog('jog-noop', deviceId, press, { why: 'no base or target' })
        return
      }
      const seeksBefore = sinkSeekCountRef.current
      jogSeekScope.run(press.id, () => onSeek(target, 'timeline'))
      // A seek the machine swallowed (its commit dedupe) never reaches the
      // player: the count says so here, beside the press.
      stepLog('machine-decision', deviceId, press, {
        target,
        machineSeeks: sinkSeekCountRef.current - seeksBefore,
      })
    },
    [playback, onSeek, recPaused, deviceId, jogLevelMs, jogSeekScope],
  )
  const onJogBack = useCallback(() => jog(-1, 'jog-back'), [jog])
  const onJogForward = useCallback(() => jog(1, 'jog-forward'), [jog])

  // Stream block. Default 16:9, drag-growable; fills the window when
  // fullscreen OR naturally landscape WITHOUT remounting LiveView (single
  // WebRTC session).
  //
  // Box sizing. In fill mode a plain absolute-fill style (no animated height
  // — reanimated leaves a vanished animated `height` STUCK on the shared
  // Animated.View instance, which made the SECOND rotation report 242px and
  // black-band the landscape). On wide the box is statically sized (mouse has
  // no pinch — height-grow disabled by branch order). The pinch height-grow
  // (opt-in) is the ONLY case that needs the animated style; otherwise a plain
  // `height` that React fully controls/resets.
  // Prev / next through the clip list — what "navigate the clips" means on a
  // camera whose clips are files and which therefore has no time axis to
  // anchor navigation to (`clips-surface.ts`). Null at the ends of the list:
  // the control greys out rather than wrapping, so reaching the end reads as
  // reaching the end.
  const stageClipId = clipStage.stage.kind === 'clip' ? clipStage.stage.clipId : null
  const framePrev = useMemo<(() => void) | null>(() => {
    if (stageClipId === null) return null
    if (clipStageStep(frameClips, stageClipId, -1) === null) return null
    return () => clipStage.step(frameClips, -1)
  }, [stageClipId, frameClips, clipStage])
  const frameNext = useMemo<(() => void) | null>(() => {
    if (stageClipId === null) return null
    if (clipStageStep(frameClips, stageClipId, 1) === null) return null
    return () => clipStage.step(frameClips, 1)
  }, [stageClipId, frameClips, clipStage])

  const streamBoxStyle = useMemo(
    () =>
      fill
        ? [styles.videoWrapFull, { height: winHeight }, boxSideStyle]
        : isWideDetail
          ? [styles.videoWrap, { width: wideStreamW, height: wideStreamH }]
          : pinchExpandsHeight
            ? [styles.videoWrap, boxAnimStyle]
            : [styles.videoWrap, { height: defaultHeight }],
    [fill, winHeight, boxSideStyle, isWideDetail, wideStreamW, wideStreamH, pinchExpandsHeight, boxAnimStyle, defaultHeight],
  )
  // The app's ready live view, behind this page (on trial, `live/ready-view/`). Off, nothing below changes.
  const readyStage = useReadyViewStage({
    root: fullscreenRef,
    boxStyle: streamBoxStyle,
    boxFillsWindow: fill,
    cover: coverLayoutStyle,
    zoom: zoom.videoStyle,
  })
  const streamBox = (
      <Animated.View ref={readyStage.boxRef} style={readyStage.open ? [streamBoxStyle, styles.seeThrough] : streamBoxStyle}>
        <View style={styles.videoContent}>
          {/* Video (transform applied to the inner RTCView via `videoStyle`). */}
          {/* Zoom transform on a WRAPPER, never on the native video layer:
              react-native-webrtc's Metal-backed video view goes BLACK when a
              scale transform is applied to it directly (V1 documented this).
              Transforming the surrounding Animated.View keeps the frame intact.
              The detection-box overlay rides inside the wrapper so boxes scale
              and pan in lockstep with the video.
              `coverLayoutStyle` sizes it in EVERY mode — 16:9 cover when the
              box is pinch-grown, the window in fill, the rail box when wide.
              It must never be swapped for a static style: reanimated leaves the
              properties it last wrote stuck on the view, which pinned the
              player to the portrait box across a rotation. */}
          <View style={coverLayoutStyle} onLayout={onCoverLayout}>
          <Animated.View style={[styles.coverZoom, zoom.videoStyle]}>
            {/* The snapshot poster is a LIVE-pause affordance ONLY. In recorded
                mode pause is a server rate-0 hold on the SAME session — the
                player keeps showing the exact held frame, never a snapshot
                (and unmounting LiveView here would kill the feeder). */}
            {disabled ? (
              /* Out of service. The hub has stopped the stream, the detections
                 and the recording, so mounting a player here would negotiate
                 against a device that will never send a frame — a spinner
                 forever, which reads as a fault rather than as a choice. */
              <View style={styles.disabledStage}>
                {/* ui-check-ok: video stage — a camera picture sits on black in both themes */}
                <PowerOff size={34} color="#9aa0a6" />
                <Text style={styles.disabledTitle}>{t('v2.cameras.disabledTitle')}</Text>
                <Text style={styles.disabledHint}>{t('v2.cameras.disabledHint')}</Text>
              </View>
            ) : !mountLiveView ? (
              /* The poster path is also the BATTERY path, and it works by not
                 mounting `LiveView` at all — nothing is negotiated, nothing is
                 woken. `useSnapshot` inside never sets `force`, the one flag
                 that walks past the hub's sleep gate, so the picture here is
                 the last frame the camera produced however old it is.
                 A scrub into a gap used to mount the player (the live-pause
                 boolean flipped on the first seeking frame) and then fall
                 through to live; `shouldMountLiveView` is the rule that
                 stops that. */
              <PausedPoster deviceId={deviceId} fill={fill} enabled={status.isLive} />
            ) : (
              <LiveView
                key={liveReloadKey}
                ref={liveRef}
                deviceId={deviceId}
                power={cameraPower}
                muted={muted}
                target={liveTarget}
                targetChoice={targetChoice}
                highlight={activeEmbedHighlight}
                overlayBridge={overlayBridge}
                onOverlayPress={onOverlayPress}
                initialSeekMs={embedInitialSeek}
                initialClip={embedInitialClip}
                onPlaybackState={onEmbedPlaybackState}
                onPlayerState={onPlayerStatus}
                onPosition={onPlayerPosition}
                onPresented={onPlayerPresented}
                onLiveCaptureError={onLiveCaptureError}
                onLiveCaptureEnded={onLiveCaptureEnded}
                onScrubDrawn={onScrubDrawn}
                onServedProfile={setServedTier}
                onClipDuration={clipStage.reportDuration}
                onClipAudio={clipStage.reportAudio}
                // The camera cut this clip's replay short (D623). Routed into
                // the stage, which is the only thing that knows WHICH clip the
                // report is about — it arrives when the stream ends, so the
                // pointer may already have moved.
                onClipIncomplete={clipStage.reportIncomplete}
                onClipAllows={clipStage.reportAllows}
                onClipRate={clipStage.reportRate}
                onPeerReconnect={onPeerReconnect}
                timelineMeasure={timelineMeasure}
                onLiveNotes={liveNotes.onLiveNotes}
                readyView={readyStage.port}
              />
            )}
            <PlaybackOverlayDriver
              store={playbackStore}
              input={{
                deviceId,
                enabled: !status.isLive,
                playhead: playback.state.playhead,
                seekTarget: playback.state.seekTarget,
                seekAnchor: playback.state.seekAnchor,
                scrubbing: playback.state.mode === 'seeking',
                paused: recPaused,
                rate: speed,
                presentedRef,
              }}
            />
          </Animated.View>
          </View>

          {/* Transparent gesture-catcher ON TOP of the video. A native video view
              (RTCPIPView) swallows touches, so the detector must wrap a plain
              View — not the video — for pinch/pan/tap to register. It sits below
              the `box-none` controls so the pills still capture their own taps. */}
          <GestureDetector gesture={videoGesture}>
            <Animated.View style={StyleSheet.absoluteFill} />
          </GestureDetector>

          {/* ACTIVE zone filter — the drawn rect stays visible on the player
              (live AND playback) while the filter applies. Non-interactive;
              same un-transformed box coordinates as the drawing overlay.
              Hidden while drawing mode shows its own (editable) rect. */}
          {timelineZone !== null && !zoneDrawing && !pictureZoomed ? (
            <ZoneActiveOverlay zone={timelineZone} />
          ) : null}
          {/* The camera's CONFIGURED zones (outline + name), off by default. */}
          {overlay.zones && !pictureZoomed ? <ConfiguredZonesOverlay deviceId={deviceId} transform={zoom.renderTransform} /> : null}

          {/* No-recording placeholder — shown when the navigated time has no
              footage (the server feeder reports a gap). Non-interactive so the
              scrub/seek controls underneath still work. */}
          {playback.state.mode === 'gap' ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.noRecOverlay]}>
              {/* ui-check-ok: video stage — a camera picture sits on black in both themes */}
              <VideoOff size={28} color="#9aa0a6" />
              <Text style={styles.noRecTitle}>{t('v2.theater.noRecording')}</Text>
              <Text style={styles.noRecHint}>{t('v2.theater.noRecordingHint')}</Text>
            </View>
          ) : null}

          {/* Per-camera highlight border — the native player always; the WebView
              embed (iOS) draws its OWN on the live edge, so there this one draws
              only over RECORDED playback, where the embed's highlight is gated
              off. Color/thickness from the global highlight appearance settings. */}
          {highlightType && !pictureZoomed && playbackOverlaysVisible && gates.border && highlightBorderEnabled(cameraHighlight) && triggerDrawsBorder(cameraHighlight, highlightType) ? (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  borderWidth: settings.highlight.thickness,
                  borderColor:
                    highlightType === 'motion'
                      ? settings.highlight.motionColor
                      : highlightType === 'audio'
                        ? settings.highlight.audioColor
                        : settings.highlight.detectionColor,
                },
              ]}
            />
          ) : null}

          {/* Go-Live: the timeline's horizontal "Go to live" pill is the single
              return-to-live affordance (it remounts the player via onGoLive). The
              old over-video pill was removed to avoid duplication. */}

          {/* Recorded transport controls were relocated OFF the video onto the
              timeline (see TimelineTransportControls, floating above the now-line
              in TheaterTimeline). The over-video jog row was removed so the nav
              controls no longer sit on the stream. */}

          {/* The battery hold uses the ORDINARY transports (the stream controls'
              play and the playback bar's play) — the dedicated centre disc +
              "sleeping" hint duplicated both and read as three play buttons
              (operator call, 2026-08-15). `batteryHold` still gates the stream
              mount itself; only the extra overlay is gone. */}

          {audioPickerOpen && !pictureZoomed ? (
            <AudioMeterPicker position={overlay.audioMeter} onPick={onSetAudioPosition} onClose={onCloseAudioPicker} />
          ) : null}

          {/* Per-player controls in the GRID TILE's on-video style: the
              controls that belong to the STREAM (play/pause · mute · talk ·
              history in fill · PiP · fullscreen). The ones that belong to TIME — go-live, ±10s,
              frame-step, speed — live in the timeline's playback bar, which
              also carries its own play/pause over the SAME binding used here.
              Visibility is parent-owned — the stage's single-tap gesture
              toggles it. */}
          <StreamOverlayControls
            frame={{ fit: fill || isWideDetail ? 'contain' : 'cover', aspect: streamAspect }}
            layer={{ config: overlay, onReserve: setReservedSlots }}
            visible={chromeVisible}
            onRequestHide={onHideControls}
            paused={effectivePaused}
            onTogglePause={onToggleEffectivePause}
            showPlayPause={showOverlayPlayPause}
            muted={muted || isSoundBlocked}
            onToggleMute={onToggleMute}
            silence={liveNotes.silence}
            /* Why the clip on the frame is silent, when the SPEED is why
               (D621). Resolved by the stage — it is the only thing that knows
               which clip the report is about — and passed through, never
               re-derived here. */
            audio={clipStage.audioNotice}
            hasTwoWayAudio={hasTwoWayAudio}
            talking={talking}
            onToggleTalk={onToggleTalk}
            onStartSystemPip={onStartSystemPip}
            fullscreen={fullscreen}
            onToggleFullscreen={fullscreenOffered ? onToggleFullscreen : undefined}
            edgePad={fill ? { left: insets.left, right: timelineBeside ? 0 : insets.right, bottom: insets.bottom } : undefined}
            timelineToggle={fill ? { dock: timelineDock, onSet: setTimelineDock } : undefined}
            ptzToggle={fullscreenPtz ? { open: ptzOverlayOpen, onToggle: onTogglePtzOverlay } : undefined}
            activity={chromeActivity}
          />

          {/* The fullscreen PTZ pad (operator, 2026-10-23): the same
              `PtzControls` the timeline's panel mounts, on glass, above the
              left disc cluster. A SIBLING of the disc group like the drive
              overlay, sharing its visibility and safe-area. */}
          {fullscreenPtz && ptzOverlayOpen ? (
            <PtzOverlay
              deviceId={deviceId}
              visible={chromeVisible}
              edgePad={{ left: insets.left, right: timelineBeside ? 0 : insets.right, bottom: insets.bottom }}
              onInteract={onChromeActivity}
            />
          ) : null}

          {/* The robot camera's landscape drive: joystick + four buttons
              (operator, 2026-09-06). A SIBLING of the disc group, sharing its
              visibility and safe-area, because it must outlive auto-hide
              while the thumb is down. Gated on the picture actually
              playing — see `drivePlaying`. */}
          {fill && hasNavigation && drivePlaying ? (
            <DriveOverlay
              deviceId={deviceId}
              visible={chromeVisible}
              edgePad={{ left: insets.left, right: insets.right, bottom: insets.bottom }}
              onOpenControls={onOpenDriveControls}
              drawer={{ open: timelineDock === 'overlay', width: drawerWidth(winWidth) }}
            />
          ) : null}

          {/* Zone-filter DRAWING MODE — topmost over the stage. The stream keeps
              playing; while mounted the overlay claims the whole touch stream
              (video tap/pinch intentionally swallowed for the drawing session). */}
          {zoneDrawing ? (
            <ZoneDrawOverlay
              zone={timelineZone}
              onConfirm={onZoneConfirm}
              onCancel={onZoneCancel}
            />
          ) : null}
        </View>
      </Animated.View>
  )

  // The two discs the WALL carries in `fill`, and the only two.
  //
  // Everything else `StreamOverlayControls` offers acts on `liveRef` — mute,
  // talk, PiP, the play/pause that pauses one session — and `liveRef` is null
  // while the wall is up. A disc that stayed visible and did nothing is the
  // failure this screen keeps hitting, so those are simply absent and the
  // per-cell equivalents live in the cells (`GridCellPanelOverlay`), while
  // transport belongs to the drawer's playback bar.
  //
  // These two survive because neither touches the player. The timeline toggle
  // is the drawer's only opener and is REQUIRED here (see `wallStage`).
  // Fullscreen is offered for the state it would otherwise trap: `fill` is also
  // what explicit fullscreen resolves to, and an operator who builds a view
  // while in fullscreen would have no way out of it — the exit lived on the
  // picture that the wall replaced.
  const wallFillDiscs: readonly OverlayDisc[] = [
    {
      // BACK. In `fill` the toolbar — and with it the only back button — lives
      // inside the edge drawer, and the swipe that used to serve here belongs
      // to the picture's gesture stage, which the wall replaced: the WebView
      // owns its own touches, so the gesture is simply gone while it is up.
      // Without this the way out of a wall built on a phone in landscape is
      // two taps behind a drawer, where a moment earlier it was one gesture.
      // Not a dead end, but a regression, and it is one disc to undo.
      id: 'back',
      icon: ArrowLeft,
      label: t('v2.common.back'),
      active: false,
      onPress: onLeave,
      cluster: 'left',
    },
    timelineDockDisc({ dock: timelineDock, onSet: setTimelineDock, cluster: 'left', t }),
    // Kept while fullscreen is ON even where the button is not offered: it is
    // the way out of the state, whatever entered it.
    ...(fullscreenOffered || fullscreen
      ? [
          {
            id: 'fullscreen',
            icon: fullscreen ? Minimize2 : Maximize2,
            label: fullscreen ? t('v2.streamBar.exitFullscreen') : t('v2.streamBar.fullscreen'),
            active: fullscreen,
            onPress: onToggleFullscreen,
            cluster: 'right' as const,
          },
        ]
      : []),
  ]

  // The WALL, in the picture's slot. Everything above that belongs to the
  // single picture — the zoom gestures, the overlays, the on-video control
  // pills, the poster — is inside `streamBox` and therefore simply not mounted
  // while this is. See the module docblock for what each of those controls gets
  // instead.
  //
  // Three appearance props are the primary's documents applied WALL-WIDE. The
  // embed takes one tier, one highlight and one box switch for the whole page,
  // and the primary is the only camera whose preferences this screen owns —
  // so the alternative to stating them here is a quality chip and a
  // view-options menu that edit a picture nobody is looking at.
  //
  // ## Rotation is a RESTYLE, never a re-parent (2026-09-02)
  //
  // The wall is now reached in all three shapes, so a phone rotating from
  // landscape to portrait moves it from a window-filling box to the picture's
  // box in the portrait column. That must not cost a renegotiation. It does
  // not, and the reason is structural rather than careful: `TheaterTimeline`
  // holds ONE stream slot at index 1 of its column in every shape
  // (`stream-slot.ts`), this element is `props.stream`'s only child in every
  // shape, and the shape is expressed as a STYLE on this same `View`
  // (`wallBoxStyle`). Same element, same parent chain, new style — React
  // reconciles it in place and `GridLiveEmbed` keeps its document, its peers
  // and its `<video>`s. Proved by identity in `workspace-grid-mount.spec.ts`.
  //
  // The fill-only disc group is the SECOND child for the same reason. In `fill`
  // the timeline lives in the compact edge drawer and its ONLY opener is a disc
  // inside `StreamOverlayControls` — which is inside `streamBox`, and therefore
  // gone the moment the wall goes up. Without this the operator would build a
  // view in landscape and lose the timeline, the camera selector and the way
  // back in one commit. It is held open (`holdOpen`, no auto-hide) because the
  // stage's single-tap gesture belongs to the picture and is not mounted here:
  // a disc that hid itself after 3.5s could not be brought back.
  const wallStage = wallShowing ? (
    <View
      testID={WALL_STAGE_TEST_ID}
      style={[
        styles.wallWrap,
        fill && timelineBeside ? { marginRight: sideTimelineWidth(winWidth) } : null,
        wallBoxStyle({
          mode: layoutMode,
          wideStreamWidth: wideSizes.streamWidth,
          portraitStreamHeight: portraitSplit.streamHeight,
        }),
      ]}
    >
      <WorkspaceStage
        devices={onScreenIds}
        primary={wallPrimary}
        liveOverlaysVisible={liveOverlaysVisible}
        onGoTo={onSwitchCamera}
        onCellPanel={onShelfPanel}
      />
      {fill ? (
        <OverlayDiscGroup
          visible
          holdOpen
          onRequestHide={NEVER_HIDE}
          items={wallFillDiscs}
          edgePad={{ left: insets.left, right: timelineBeside ? 0 : insets.right, bottom: insets.bottom }}
        />
      ) : null}
    </View>
  ) : null

  // Every transport command the timebar still carries, mirrored onto the wall.
  //
  // Unconditional: with no wall mounted the bus has no sinks and this costs one
  // empty iteration — a gate on "is the wall up" would be a second answer to a
  // question `GridLiveEmbed`'s own mount already answers by registering.
  //
  // Built plainly rather than memoised, on purpose. `onToggleEffectivePause` is
  // a bare function in this scope and always has been, and `stream` below is a
  // fresh element every render, so `TheaterTimeline`'s `memo` has never been
  // load-bearing here. Wrapping it in `useMemo` would have meant `useCallback`
  // on that function and on the three it closes over, which the compiler then
  // reports as four new bailouts in the file with the most bailouts in the repo.
  const wallPlayback = fanOutPlaybackToWall({
    primary: {
      onSeek: (epochMs, source) => timelineMeasure.tap(source, () => onSeek(epochMs, source)),
      onScrubBegin: (source) => timelineMeasure.drag(source, () => playback.beginScrub(source)),
      onScrubMove: playback.moveScrub,
      onScrubCommit: (epochMs, source) => timelineMeasure.release(() => onScrubCommit(epochMs, source)),
      onGoLive: () => timelineMeasure.goLive(leaveClipToLive),
      onTogglePlayPause: onToggleEffectivePause,
      onSelectRate,
    },
    broadcast: gridPlaybackBus.broadcast,
    paused: effectivePaused,
  })

  /**
   * Leaving clips mode lands on the recorded axis AT THE CLIP'S INSTANT.
   *
   * > *"quando chiudo la modalità clip deve tornare sul playback sul punto che
   * > lasciamo dalla modalità clip"*
   *
   * Two actions, in this order and not the other: the clip is RELEASED first,
   * because while it holds the frame the scrub family is routed to the clip
   * feeder on the file's own axis (`timeline-session.ts`) — seeking first
   * would drive the clip, not the recording, and the operator would watch the
   * clip jump instead of leaving it.
   *
   * `null` means no clip was on the frame: nothing to resume to, so nothing is
   * seeked and the recorded playhead is left exactly where it was.
   */
  const onLeaveClipsMode = useCallback(
    (resumeAtMs: number | null): void => {
      closeClipStage()
      if (resumeAtMs === null) return
      withTimelineHand({ by: 'app', atMs: Date.now() }, () => wallPlayback.onSeek(resumeAtMs, 'timeline'))
    },
    [closeClipStage, wallPlayback],
  )

  // The theater timeline: fills the remaining height in the mobile stack, or
  // the fixed right rail on wide. Unmounts entirely in fill mode (where the
  // landscape drawer mounts its own copy). Panels are laid out by whichever of
  // those columns is hosting it — there is no `align` / `maxWidth` to choose.
  const renderTimeline = () => (
    <TheaterTimeline
      ref={timelineRef}
      frameHeader
      seeThrough={readyStage.open}
      onStreamSlotLayout={readyStage.onMoved}
      layoutMode={layoutMode}
      railWidth={wideSizes.railWidth}
      stream={wallStage ?? streamBox}
      // A clip that is a FILE comes UP here rather than opening a player of its
      // own down there: the frame is this screen's, and so is the machine that
      // has to be detached for it (D570).
      onOpenClipInFrame={clipStage.open}
      onClipsChange={publishFrameClips}
      onClipsFinished={onClipsFinished}
      // The REEL — the ~38% under the picture that `STREAM_MAX_HEIGHT_FRACTION`
      // has reserved and left empty since it was written: the other cameras'
      // snapshots, reduced to one scrolling row as soon as the wall is up
      // (`BelowStreamArea`, rules in `workspace-grid.ts`).
      //
      // `wide` only, and that is now the ONLY thing this predicate decides. In
      // `stack` the timeline already owns the space under the picture and in
      // `fill` the picture owns the window, so a phone has no reel in either
      // shape — while having a WALL in both. Those two answers stopped being
      // the same one on 2026-09-02; `shouldShowCameraShelf` is the reel's, and
      // `canHostWorkspaceWall` is the wall's (asserted by value in
      // `camera-shelf.spec.ts` and `workspace-grid.spec.ts`, and at the mount
      // in `workspace-grid-mount.spec.ts`).
      belowStream={
        shouldShowCameraShelf(layoutMode) ? (
          <BelowStreamArea
            // The PICTURE's width, not the column's. Everything under the
            // picture is drawn to the same number the picture is drawn to, so
            // the reel ends exactly where the wall above it ends — see
            // `BelowStreamArea` for the two sources that used to disagree.
            width={wideSizes.streamWidth}
            currentDeviceId={deviceId}
            wallShowing={wallShowing}
            onGoTo={onSwitchCamera}
            onCellPanel={onShelfPanel}
            onOpenPlayback={onShelfOpenPlayback}
          />
        ) : null
      }
      deviceId={deviceId}
      // The whole view, picture first. With no view this is `[deviceId]` and
      // every read below takes its singular path — camera-detail unchanged.
      scopeIds={onScreenIds}
      drawerExpanded={landscapeDrawerOpen}
      drawerBeside={timelineBeside}
      name={name}
      onBack={onLeave}
      deviceBinding={{
        cameraName: name,
        hasPtz,
        hasBattery,
        hasNetworkLink,
        hasNavigation,
        // The camera panel's three callbacks travel as ONE group — see
        // `TimelineCameraJumpBinding`. This screen always has somewhere to
        // jump; whether the BUTTON is drawn is the timeline's own tablet
        // question, not this screen's.
        cameraJump: {
          onSwitchCamera,
          onOpenAdhocGrid: onCameraSelection,
          cameraSelection,
          keepPanelOpen: keepsPanelOpen(layoutMode),
          viewIds: wallShowing ? onScreenIds : NO_VIEW_IDS,
        },
      }}
      // The controls that act on THIS camera, in one group — the grid page
      // omits it entirely (`TimelineSingleCameraBindings`).
      singleCamera={{
        // The chip shows the PREFERENCE the operator picked — not
        // `effectiveQuality`. Off the LAN `auto` is clamped to `low`
        // (`liveTarget` / `qualityForRoute`); the chip then adds "(remote)"
        // (`remoteClamped`). An explicit pick is never clamped, so it never
        // wears the note.
        //
        // With the wall up the chip states the WALL's tier — the same session
        // value the wall's bar sets, so the two can never disagree, and never
        // written into this camera's preferences (`workspace-wall-options.ts`).
        streamBinding: wallShowing
          ? { quality: wallQualityPick ?? WALL_DEFAULT_QUALITY, onSelectQuality: onWallQualityChange }
          : {
              quality,
              onSelectQuality: onQualityChange, remoteClamped: isRemoteClamped(quality, routeChannel, autoByHub),
              ...(liveNotes.reduced === undefined ? {} : { reduced: liveNotes.reduced }),
            },
        viewOptionsBinding: {
          highlight: cameraHighlight,
          onSetHighlight: onSetCameraHighlight,
        },
        overlayBinding: { config: overlay, onChange: onSetOverlay },
        hasDoorbell,
        // The linked-devices route the 2026-09-02 toolbar removal assumed was
        // already covered. It was not on THIS screen: the surfaces it named —
        // the shelf and the wall tile — are the two the single-camera player
        // does not mount, so the button vanished entirely. It posts the SAME
        // intent a wall tile posts, answered by the same host.
        onOpenLinkedDevices: () => {
          onShelfPanel('devices', deviceId)
        },
        // The chip acknowledges the press. Derived from the SAME state the host
        // renders from, so "lit" and "open" cannot disagree.
        linkedDevicesOpen: shelfPanel?.kind === 'devices' && shelfPanel.deviceId === deviceId,
        // The zone rect is DRAWN on the picture (`ZoneDrawOverlay`) and only
        // filtered by the timeline. With the wall up there is no picture to
        // draw it on and no single frame it would be normalised against, so the
        // binding is withheld and the zone button is not drawn — rather than
        // left visible over a control that could do nothing.
        ...(wallShowing
          ? {}
          : { zone: { zoneRect: timelineZone, drawing: zoneDrawing, onRequestZoneDraw, onClearZone } }),
      }}
      mode={playback.state.mode}
      // While a CLIP holds the frame the chrome names the clip, not the
      // session. The machine is deliberately untouched by a clip, so
      // `selectActiveEpoch` goes on reporting wherever the timeline was left —
      // which is how a card labelled 16:00 came to sit under a frame saying
      // 21:00, and read as the list being wrong (2026-09-21).
      activeEpoch={clipEpochOnFrame ?? selectActiveEpoch(playback.state)}
      seekAnchor={playback.state.seekAnchor}
      onSeek={wallPlayback.onSeek}
      onLeaveClipsMode={onLeaveClipsMode}
      onScrubBegin={wallPlayback.onScrubBegin}
      onScrubMove={wallPlayback.onScrubMove}
      onScrubCommit={wallPlayback.onScrubCommit}
      onGoLive={wallPlayback.onGoLive}
      liveLocked={playback.state.liveLocked}
      onToggleLiveLock={playback.toggleLiveLock}
      // The live clip is written by the picture's `<LiveView>`; with the wall up
      // there is no handle to start one on, so the flow is withheld — and with
      // no camera to export from either, the bar draws no record control at all
      // (`resolveRecordControl` returns undefined when the mode's flow is
      // absent).
      // Neither flow while a CLIP holds the frame: a live capture would record
      // the stored file off the <video>, and an export selection would cut the
      // recorder's footage under a picture that is not it. The file on screen
      // already has its own download (`clip-download.ts`). Absent binding ⇒
      // absent control, never a disabled one (`record-control.ts`).
      liveCapture={wallShowing || clipHeld ? undefined : liveCaptureBinding}
      exportSelection={wallShowing || clipHeld ? undefined : exportSelection}
      // The frame on screen into the Activity list. Not while a clip holds the
      // frame (a stored file has its own download) nor behind the wall.
      onSnapshot={wallShowing || clipHeld ? undefined : takeSnapshot}
      // The speed a clip has, which may be less than the one that was chosen.
      playbackRate={clipStage.rate ?? speed}
      // The SAME binding the on-video overlay receives — see the declaration.
      paused={effectivePaused}
      servedTier={servedTier}
      autoProfile={autoProfile}
      onTogglePlayPause={wallPlayback.onTogglePlayPause}
      loading={transportLoading}
      streamFault={streamFaultBinding}
      scrubDirection={selectScrubDirection(playback.state)}
      onJogBack={onJogBack}
      onJogForward={onJogForward}
      // A clip in the camera's own frame (D575) turns the jog pair into clip
      // stepping. These handlers already existed for the clip SHEET, which a
      // frame clip no longer draws — so `clipStage.step` went unreachable and
      // there was no way from one clip to the next but the list.
      clipHeld={clipStage.stage.kind === 'clip'}
      // WHICH clip, not just that there is one: the clips list highlights the
      // running row and draws its progress on it, and a boolean cannot say
      // which row that is.
      clipOnFrameId={clipStage.stage.kind === 'clip' ? clipStage.stage.clipId : null}
      onClipPrev={framePrev}
      onClipNext={frameNext}
      // Where inside the file the picture is, and the drag along it. The
      // timeline forwards it only while its surface says a FILE is on screen.
      clipProgress={{ progress: clipStage.progress, controls: clipStage.controls, ...clipStage.seek }}
      // The switch and the state it drives are ONE value: the chip is lit from
      // the same `clipLoop` the hook above is acting on.
      clipLoop={clipStage.canLoop ? { enabled: clipLoop, onToggle: onToggleClipLoop } : undefined}
      // The camera's own answer about its clips (D612) — the speed menu reads
      // it whether or not a file is on the frame, which is why it is a prop of
      // its own rather than a field of `clipProgress`.
      clipControls={clipStage.controls}
      // The verdict on the held clip's replay, already resolved against the
      // clip on the stage. Drawn in the chrome stack under the playback bar,
      // where this screen already says the stream is in trouble — and with no
      // retry beside it, because a second dial contends for the camera's
      // single replay lane (the operator's own choice, 2026-09-24).
      clipIncomplete={clipStage.incompleteNotice}
      silence={(capturing ? liveNotes.soundlessRecording : undefined) ?? (wallShowing || muted ? undefined : liveNotes.silence)}
      unplayed={wallShowing ? undefined : liveNotes.unplayed}
      onStepFrame={onStepFrame}
      onSelectRate={wallPlayback.onSelectRate}
    />
  )
  return (
    <View style={styles.screenRow}>
      <View
        ref={fullscreenRef}
        onLayout={onRootLayout}
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: readyStage.open ? 'transparent' : colors.background,
          paddingTop: fill ? 0 : topInset,
        }}
      >
      {readyStage.open ? (
        <ReadyViewBackdrop boxStyle={streamBoxStyle} at={readyStage.at} boxFillsWindow={fill} color={colors.background} />
      ) : null}
      {/* Over the black video (fill) the bar text is always light; in portrait it
          sits over the themed background, so follow the theme to stay legible. */}
      <Stack.Screen options={detailStatusBar({ fill, mode })} />
      <StatusBar hidden={fill} style={fill ? 'light' : mode === 'dark' ? 'light' : 'dark'} />

      {/* The camera-detail column, whole. `TheaterTimeline` owns the toolbar,
          the picture slot, the body, the landscape drawer and the wide rail —
          because that is the only arrangement in which the player has ONE
          parent across every layout. Two attempts to keep the picture here and
          the chrome there both remounted it (1.0.263 by re-parenting on
          rotation, 1.0.265 by positioning an absolute host from a
          parent-relative `onLayout` offset). The screen no longer places the
          picture at all. */}
      {renderTimeline()}

      {/* Nothing that belongs to THIS camera floats here. Every panel that used
          to be rendered at this point — PTZ, linked devices, the camera
          switcher, the view-options menu, the quality picker — and both
          management `<Modal>`s take over the TIMELINE body
          (`TimelineBodyPanel`), laid out by the column that hosts it, and no
          `topOffset` is derived from the video box's animated height.

          The one exception is a panel about ANOTHER camera, opened from the
          shelf. It cannot live in the timeline body: that body is bound to
          `deviceId`. It is the wall's host, unchanged, and it centres itself —
          so it needs no offset and the rule above is intact for everything it
          was written about. */}
      <GridCellPanelOverlay
        panel={shelfPanel}
        cameraName={shelfPanelCameraName}
        hasPtz={shelfPanelHasPtz}
        onSelect={(kind) => setCellPanel({ kind, deviceId: shelfPanel?.deviceId ?? deviceId })}
        onClose={closeCellPanel}
      />

      {/* The clip player. A SHEET, deliberately: it is a second player and says
          so, and it holds no opinion about the playback machine — which is
          exactly what 1.0.512 got wrong. Renders nothing while idle. */}
      <ClipStageView
        stage={clipStage.stage}
        playback={clipStage.playback}
        onPrev={framePrev}
        onNext={frameNext}
        onClose={closeClipStage}
      />

      </View>
    </View>
  )
}

/** Top ladder rung — a full-bleed poster never benefits from more. */
const POSTER_SNAPSHOT_WIDTH = 960

/** Frozen stream surface shown while paused: the server-owned snapshot over
 *  black. The platform image cache shows the last-fetched frame instantly (even
 *  cold-start) — no client-side poster store. */
function PausedPoster({
  deviceId,
  fill,
  enabled,
}: {
  deviceId: number
  fill: boolean
  /** Enrol keep-warm capture only on the live edge. A recorded gap still
   *  paints this poster, but naming the camera in getSnapshotLinks would
   *  recapture the live restream while the operator is in the archive. */
  enabled: boolean
}) {
  // Full-bleed, but still not the 4 K capture: the top ladder rung is a
  // 960-wide frame, which is more than any phone or tablet can show and about
  // 5% of the bytes. Anything that genuinely needs the frame AS CAPTURED (the
  // zone-drawing overlay, which derives geometry from it) asks for no width.
  const snapshot = useSnapshot(deviceId, enabled, POSTER_SNAPSHOT_WIDTH)
  return (
    <View style={styles.poster}>
      {/* While the snapshot link resolves (a few seconds against a cold hub),
          the stage was raw BLACK — which on a sleeping camera read as "broken"
          (operator report, 2026-08-15). The shimmer fills exactly the box the
          frame will paint. */}
      {snapshot.uri === null ? <SkeletonBox /> : null}
      <SnapshotImage
        source={snapshot}
        deviceId={deviceId}
        style={StyleSheet.absoluteFill}
        // Match the VIDEO's fit, or pausing visibly re-frames the scene. In
        // fill (landscape / fullscreen) the stream letterboxes inside the
        // window — `contain` — while the poster was covering, so a paused
        // camera jumped to a cropped, full-bleed still. Outside fill the box
        // already carries 16:9 and `cover` is the right choice.
        contentFit={fill ? 'contain' : 'cover'}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  /** Rail + screen. The rail is OUTSIDE the element the web Fullscreen API
   *  elevates, which is what makes deliberate fullscreen hide it for free. */
  screenRow: { flex: 1, flexDirection: 'row' },
  videoWrap: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    backgroundColor: '#000', // ui-check-ok: video stage — a camera picture sits on black in both themes
  },
  /** The ready live view is behind the page: nothing may be painted in the box. */
  seeThrough: { backgroundColor: 'transparent' },
  /** The WALL's wrapper. The BOX is `wallBoxStyle(...)`, composed over this —
   *  it differs per layout shape and every shape must state one, which is why
   *  no width, height or flex is written here.
   *
   *  In `wide` that box is the picture's width and every point of height the
   *  reel below it does not take: the picture is a 16:9 box with the snapshot
   *  rows filling the rest of the column, while the wall takes the column down
   *  to `SHELF_STRIP_HEIGHT` and the reel becomes the one-row strip that
   *  reserves exactly that (`workspace-grid.ts`). `BelowStreamArea` drops its
   *  own `flex` in that state, or the two would split the column instead. */
  wallWrap: { overflow: 'hidden' },
  /** Fill mode. No zIndex: the picture's stacking order belongs to the SLOT
   *  that hosts it (`STREAM_SLOT_Z` in `stream-slot.ts`) — here it would only
   *  rank the player against siblings it does not have, while the comparison
   *  that matters (picture vs the landscape drawer) happens one level up. */
  videoWrapFull: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000', // ui-check-ok: video stage — a camera picture sits on black in both themes
  },
  /** Fills the plain layout `View` (`coverLayoutStyle`); carries only the zoom transform. */
  coverZoom: { flex: 1 },
  videoContent: {
    flex: 1,
    overflow: 'hidden',
  },
  disabledStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#000', // ui-check-ok: video stage — a camera picture sits on black in both themes
  },
  disabledTitle: { color: '#e8eaed', fontSize: 15, fontWeight: '700' }, // ui-check-ok: video stage — a camera picture sits on black in both themes
  disabledHint: { color: '#9aa0a6', fontSize: 12 }, // ui-check-ok: video stage — a camera picture sits on black in both themes
  noRecOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.55)', // ui-check-ok: video stage — a camera picture sits on black in both themes
  },
  noRecTitle: {
    color: '#e8eaed', // ui-check-ok: video stage — a camera picture sits on black in both themes
    fontSize: 15,
    fontWeight: '600',
  },
  noRecHint: {
    color: '#9aa0a6', // ui-check-ok: video stage — a camera picture sits on black in both themes
    fontSize: 12,
  },
  poster: {
    flex: 1,
    backgroundColor: '#000', // ui-check-ok: video stage — a camera picture sits on black in both themes
  },
})
