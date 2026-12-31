/**
 * TimelinePlaybackBar — the PERMANENT playback band, docked directly under the
 * timeline's main toolbar. ONE row, nothing behind a "more" button
 * (planning#1296):
 *
 *   [ LIVE | speed over quality ]   [ -10 | step | PLAY | step | +10 ]   [ record | v ]
 *
 *  - Left, ONE glass segmented group: LIVE (go-to-live, or the live badge with
 *    its lock) and the chip that shows the selected speed AND quality together,
 *    speed above, quality below. The chip opens one menu with both choices.
 *  - Centre, the transport. Paused: five buttons, the two frame steps joined to
 *    Play in one pill. Playing: three. A held clip turns the +-10 s pair into
 *    previous / next clip.
 *  - Right, ONE export split button: the face is Record (the primary, or the
 *    clip loop while a clip is held), the caret opens Snapshot and Training
 *    export. While a capture or a selection runs, Discard + Accept take its place.
 *
 * Sizes are fixed points (36 pt buttons, a 42 pt Play) spread by
 * `space-between`, so the row's width is a sum `playback-bar-fit.ts` prices
 * exactly: the transport is at the row's exact centre, so each side group must
 * fit half the room beside it; paused at 375 and 390 pt the +-10 s drop (the
 * steps stay).
 *
 * What the BAR carries varies with the playback mode (`playbackBarLayout`): at
 * the live edge LIVE and Play; in the recorded modes the whole transport.
 *
 * The LIVE LOCK is that same leading control at the live edge (tap toggles
 * it). Off live the slot is return-to-live and the lock is gone — two chips
 * that both speak for the live edge is the defect.
 *
 * Play/pause lives here off the video surface, and the connecting/seeking ring
 * comes with it. During a scrub that same disc shows the DIRECTION of the drag
 * instead (see `scrubDirection`).
 *
 * What it does not carry is a failure REPORT: every "this did not load" is
 * rendered by `TimelineFaultNotice`, docked immediately under this band.
 *
 * Presentational + controlled: the parent owns every piece of state except
 * which dropdown is open. The dropdowns are `PlaybackBarPopover`.
 */
import type { ViewInstance } from 'react-native'
import type { ServedProfileReport } from '../../../recording/recording-messages.js'
import {
  autoProfileBadgeText,
  autoProfileResolutionSuffix,
  type AutoProfileBadge,
} from './auto-profile-badge.js'
import React, { useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import Animated from 'react-native-reanimated'
import { useDockTransitions } from '../../../theme/motion.js'
import { useTranslation } from 'react-i18next'
import {
  Play, Pause, RotateCcw, RotateCw, SkipBack, SkipForward, StepBack, StepForward, ChevronDown, ArrowUp,
  FastForward, Rewind, Lock, LockOpen, Radio, Check, X, Repeat, Camera, Clapperboard, Trash2, Download, GraduationCap,
} from '../../../lib/icons.js'

import { useTimelineScale } from './TimelineScaleProvider.js'
import { hitSlopFor } from '../../../timeline/timeline-scale-tokens.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { useKindPaint } from '../../../../shared/palette.js'
import { GLASS_BAR, MENU, RADIUS, TABULAR, TYPOGRAPHY } from '../../../theme/tokens.js'
import { glassAccentPaint } from '../../ui/GlassActionBar.js'
import { GlassPressable } from '../../ui/GlassButton.js'
import { GlassSurface } from '../../ui/GlassSurface.js'
import { playbackBarLayout } from './timeline-layout.js'
import {
  BAR_BUTTON,
  CENTRE_GLYPH,
  centreButton,
  centreGroupHeight,
  chipSegmentWidth,
  EXPORT_CARET,
  EXPORT_FACE,
  liveSegmentWidth,
  playbackBarCompact,
  playbackBarGutter,
  playbackBarMetrics,
  playbackBarSlotWidths,
  type PlaybackBarHost,
  type PlaybackBarTrailing,
} from './playback-bar-fit.js'
import { PlaybackBarPopover } from './PlaybackBarPopover.js'
import { useAfterClose } from '../../ui/modal-close.js'
import { CaptureBlock, CaptureSegment } from './CaptureBlock.js'
import type { PlaybackBarQuality } from './playback-bar-bindings.js'
import type { PopoverDirection } from './popover-placement.js'
import { TransportSpinnerRing } from './TransportSpinnerRing.js'
import { ClipProgressBar } from './ClipProgressBar.js'
import type { ClipProgressBinding } from '../../../clips/clip-progress.js'
import type { ClipLoopBinding } from '../../../clips/clip-loop.js'
import {
  type PlaybackMachineMode,
  type ScrubDirection,
} from '@dominevo/ui-library/playback'
import type { RecordMenuAction } from '../../../recording/record-menu.js'
import type { RecordControlBinding } from '../../../recording/record-control.js'
import { playbackRateMenuOrder, formatRateLabel } from '../recorded-transport.js'
import { JOG_LEVELS_MS, jogBadgeFontSize, jogLevelBadge, type JogLevelMs } from '../../../lib/jog-level.js'
import { useJogLevelStore } from '../../../store/jog-level-store.js'
import {
  clipControlDisabled,
  clipRateAllowed,
  clipRateChoices,
  clipRateMenuShown,
  clipStepBackAllowed,
  LEGACY_CONTROLS_VIEW,
  type ClipControlsView,
} from '../../../clips/clip-controls.js'

/** What the bar hands the host's training control to draw itself with. */
export interface TrainingCollectView {
  readonly appearance: 'hidden'
  readonly enabled: boolean
  readonly openRef: { current: (() => void) | null }
  readonly onAvailable: (available: boolean) => void
}

export interface TrainingCollect {
  /** The frame can be sent now: recorded, paused, nothing armed. */
  readonly enabled: boolean
  readonly render: (view: TrainingCollectView) => React.ReactNode
}

export interface TimelinePlaybackBarProps {
  /** Machine mode — decides which controls the band carries. */
  readonly mode: PlaybackMachineMode
  /**
   * The selected play rate (never 0 — pause is a separate control).
   *
   * **The menu says nothing about sound, and that is a decision, not a gap.**
   * The hub's recorded transport re-paces frames it has already decoded and
   * drops audio at any rate but 1x (`clip-stream-feeder.ts`: `if (this.rate
   * !== 1) { this.audioDroppedRate += 1; return true }`). This menu used to
   * carry a footer saying so. The operator asked for it gone, was told in as
   * many words that it was the only place the viewer stated the fact and that
   * un-muting at 2x would then be silence with no explanation, and answered
   * *"non fa niente, lasciamolo muto e' ok"* (2026-09-23).
   *
   * So do not re-add it as a D62 fix. Silence at a non-1x rate is known,
   * accepted and deliberately unexplained here; if it is ever to be said
   * again, the mute control is the place, because that control already owns
   * the question the operator is asking when he notices.
   */
  readonly rate: number
  /** Effective pause: the live poster pause, or the recorded rate-0 hold. */
  readonly paused: boolean
  /**
   * The recorded tier the player is really on, next to the one it asked for.
   * Drawn as one small letter beside play — H, M or L — muted when it is the
   * tier asked for, warm when the hub had to serve a lower one. Never a
   * message: the operator asked for that. Hidden while live.
   */
  readonly servedTier?: ServedProfileReport | null
  /**
   * Under Auto quality: the profile actually selected, live AND recorded
   * (planning#733). When present it replaces the recorded-only tier letter;
   * `pending` while not yet known — never a guessed rung.
   */
  readonly autoProfile?: AutoProfileBadge | null
  /** The picture is not there yet (live connecting / recorded seek in flight) —
   *  drawn as a ring around play/pause, which stays fully tappable. */
  readonly loading: boolean
  /**
   * The player reported a HARD failure — the ring around play/pause turns
   * danger-coloured.
   *
   * A BOOLEAN, not the reason: the reason (and its retry) belong to
   * `TimelineFaultNotice`, the one slot under this bar where every failure in
   * the theater is reported. This bar used to carry both, in its trailing slot,
   * where it fought the speed selector for the space and gave the operator a
   * second grammar for "something broke".
   */
  readonly faulted?: boolean
  /**
   * Which way an in-flight scrub is heading, or null when no drag is active.
   *
   * While it is set, the play/pause control shows that direction instead —
   * during a drag the button cannot be pressed anyway (the finger is on the
   * timeline), and what the operator needs from it is the answer to "which way
   * am I going", which nothing else on screen states.
   */
  readonly scrubDirection?: ScrubDirection | null
  readonly onTogglePause: () => void
  readonly onJogBack: () => void
  readonly onJogForward: () => void
  /**
   * The previous / next CLIP, when one holds the frame (D575). The jog pair
   * carries them — see `PlaybackBarLayout.jogMeans` for why that pair and not
   * a new one. Absent ⟺ there is no clip to step between, and then the pair
   * keeps its ±10 s meaning.
   */
  readonly onClipPrev?: (() => void) | null
  readonly onClipNext?: (() => void) | null
  /** A clip holds the frame. Drives `jogMeans`, nothing else. */
  readonly clipHeld?: boolean
  /**
   * The held clip's position inside its file, and the drag that moves it
   * (`clip-progress.ts`). Drawn as the band's SECOND ROW while `clipHeld`.
   * Absent ⟺ this surface has nothing to say about the file's inside — the
   * row is then not drawn, never drawn empty.
   */
  readonly clipProgress?: ClipProgressBinding
  /**
   * The LOOP switch: at the end of the held file, play it again from the
   * start (`clip-loop.ts`).
   *
   * ABSENT ⟺ this surface has no clip to loop — the same rule
   * {@link clipProgress} and {@link record} follow, and the bar reads it
   * through the SAME statement that a file is on screen, so a visible switch
   * with nothing to loop cannot be built out of two flags.
   *
   * Never DISABLED: absent too when the clip says it cannot go back to its
   * start (`useClipStage.canLoop`), because then it cannot be played again.
   */
  readonly clipLoop?: ClipLoopBinding
  /** Frame-step. Absent ⟺ the surface cannot step (a wall of N), and then the
   *  two step buttons are not drawn at all. */
  readonly onStepFrame?: (dir: 1 | -1) => void
  readonly onSelectRate: (rate: number) => void
  /** Return the player to the live edge (remounts the WebRTC session). */
  readonly onGoLive: () => void
  /** A surface with no live edge (a recorded clip) names the go-live slot
   *  "restart": the slot then draws a restart glyph and speaks this label. */
  readonly restartLabel?: string
  /**
   * The live lock, drawn as part of the leading control.
   *
   * Armed, the operator can browse the timeline while the picture stays where
   * it is; the transport keeps controlling that picture. It is deliberately NOT
   * a second Live button: the bar has one leading slot for the live edge, and
   * two controls speaking for it is what the layout model forbids.
   *
   * `onToggleLiveLock` ABSENT ⟺ this surface has no live lock, and then the
   * leading slot is a LIVE badge that takes no press — never a padlock that
   * does nothing. The handler is the ONE authority for that (`onStepFrame`'s
   * rule on this same bar); `liveLocked` without it is meaningless and the
   * layout is fed from the handler, so the two cannot disagree.
   *
   * Absent on the on-demand overlay: browsing a tape while the picture stays
   * put needs somewhere to browse INTO, and that window has a day strip, a
   * picture and no preview.
   */
  readonly liveLocked?: boolean
  readonly onToggleLiveLock?: () => void
  /**
   * The ONE record control. ABSENT ⟺ this surface cannot record — a wall of N
   * has neither a decoded picture of its own nor a single camera to export, and
   * an absent binding means an absent control, not a disabled one (the rule
   * every other per-camera control on this bar follows).
   */
  readonly record?: RecordControlBinding
  /**
   * What the hub says this camera's clips can be driven to do, and how well
   * that is known (`clip-controls.ts`, D612).
   *
   * It decides the rate LADDER and the backward frame-step. Absent ⟺ this
   * surface has no clip source to ask about (the on-demand overlay, a wall),
   * and then every control is live — {@link LEGACY_CONTROLS_VIEW}, which is
   * the freedom this app always had and not the safest answer.
   *
   * A rate this camera cannot serve is drawn DISABLED and never dropped: a
   * menu that silently stopped at 1× would be indistinguishable from a viewer
   * that never built 2×, and the operator files a missing feature instead of
   * a camera limitation (D62). Only a `present` answer may disable anything —
   * a pending read claims nothing (D315).
   */
  readonly clipControls?: ClipControlsView
  /**
   * "Send this frame to training": the "Training export" row of the export
   * split button's menu. The host supplies the control and whether it can be
   * used NOW (recorded, paused); the bar supplies where it is drawn. Absent ⟺ none.
   */
  readonly trainingCollect?: TrainingCollect
  /**
   * The quality choice the camera header's "Auto" button used to carry, MOVED
   * onto the bar (the SAME options and handler): the lower line of the speed /
   * quality chip, and the quality section of the menu it opens. Absent, or
   * with a single option ⟺ no selector; the chip then still says what is
   * served, when something is, and opens nothing for quality.
   */
  readonly quality?: PlaybackBarQuality
  /**
   * Told whether the bar carries the quality selector, so the camera header can
   * drop its own "Auto" button while it does — the selector is never shown
   * twice, and a surface with no bar keeps the header's.
   */
  readonly onQualityMoved?: (moved: boolean) => void
  /**
   * The bar is docked OVER the video (the landscape / fill drawer): drawn as
   * glass, which lets the picture through, instead of the opaque `background`
   * it wears when it sits below the picture. Default false.
   */
  readonly overlay?: boolean
}

/** What the speed / quality chip draws and speaks. */
interface ChipSpec {
  /** The chosen quality (Auto, High, …) — the chip's lower line; null ⟺ none to show. */
  readonly line: string | null
  /** The stream actually served; null ⟺ the choice already says it. Named in the menu's header. */
  readonly served: string | null
  readonly degraded: boolean
  /** The spoken label of the quality half. */
  readonly label: string | null
}

/** Corner radius of the bar when it floats over the video as glass. */
const OVERLAY_RADIUS = RADIUS.xl + RADIUS.lg
/** The three glass groups are `GLASS_BAR` pills: left chip group, transport, export split. */
const GROUP_HEIGHT = GLASS_BAR.height
const GROUP_RADIUS = GROUP_HEIGHT / 2
const CHIP_FONT = TYPOGRAPHY.size.sm
const CHIP_SUB_FONT = 10

/** Which of the bar's dropdowns is open — one at a time. */
type OpenMenu = 'none' | 'chip' | 'record' | 'export'

/** The two equal side slots of the row (the transport between them is centred). */
export const SLOT_START_TEST_ID = 'playback-bar-slot-start'
export const SLOT_END_TEST_ID = 'playback-bar-slot-end'

/** The speed / quality chip. */
export const CHIP_TEST_ID = 'playback-bar-chip'
/** The level drawn on the ↺ / ↻ icons (absent while a clip holds the frame). */
export const JOG_BADGE_TEST_ID = 'playback-bar-jog-badge'
/** One row of the chip's jog-level section: `${JOG_LEVEL_OPTION_TEST_ID}-${ms}`. */
export const JOG_LEVEL_OPTION_TEST_ID = 'playback-bar-jog-level-option'

/** The digit's size follows the bar glyph it sits in (0.42x, at least 8 pt). */
const JOG_BADGE_FONT = jogBadgeFontSize(CENTRE_GLYPH)

/** The spoken span of each level (menu rows and the jog buttons' labels). */
const JOG_SPAN_KEYS: Readonly<Record<JogLevelMs, string>> = {
  1000: 'v2.playback.jogSpan.s1',
  5000: 'v2.playback.jogSpan.s5',
  10000: 'v2.playback.jogSpan.s10',
  30000: 'v2.playback.jogSpan.s30',
  60000: 'v2.playback.jogSpan.m1',
}

/** One row of the chip's quality section: `${QUALITY_OPTION_TEST_ID}-${value}`. */
export const QUALITY_OPTION_TEST_ID = 'playback-bar-quality-option'
/** The export split button's caret: Snapshot and Training export. */
export const EXPORT_MORE_TEST_ID = 'playback-bar-export-more'
/** The Training export row of the caret's menu. */
export const TRAINING_ROW_TEST_ID = 'theater-send-frame-to-training-row'

/** Start recording: a live capture at the live edge, a selection off it. ONE
 *  control and ONE test id, because there is exactly one way to arm either. */
export const RECORD_TEST_ID = 'playback-bar-record'
/** Keep it: share the clip, or create the export. The irreversible press. */
export const RECORD_ACCEPT_TEST_ID = 'playback-bar-record-accept'
/** Throw it away. Creates nothing and cancels nothing — for the selection there
 *  is nothing on the hub yet, which is the whole reason it is made on Accept. */
export const RECORD_DISCARD_TEST_ID = 'playback-bar-record-discard'

export function TimelinePlaybackBar({
  mode,
  rate,
  paused,
  servedTier = null,
  autoProfile = null,
  loading,
  faulted = false,
  scrubDirection = null,
  onTogglePause,
  onJogBack,
  onJogForward,
  onClipPrev = null,
  onClipNext = null,
  clipHeld = false,
  clipProgress,
  clipLoop,
  onStepFrame,
  onSelectRate,
  onGoLive,
  restartLabel,
  liveLocked = false,
  onToggleLiveLock,
  record,
  clipControls = LEGACY_CONTROLS_VIEW,
  trainingCollect,
  quality,
  onQualityMoved,
  overlay = false,
  hidden = false,
}: TimelinePlaybackBarProps & { readonly hidden?: boolean }) {
  const { t } = useTranslation()
  const dock = useDockTransitions()
  const { colors } = useTheme()
  const ui = useTimelineScale()
  const paint = useKindPaint()
  const [openMenu, setOpenMenu] = useState<OpenMenu>('none')
  const chipAnchorRef = useRef<ViewInstance>(null)
  const recordAnchorRef = useRef<ViewInstance>(null)
  const exportAnchorRef = useRef<ViewInstance>(null)
  // Put away (the other bar has its place): no row, and no menu left up.
  if (hidden && openMenu !== 'none') setOpenMenu('none')
  const closeMenu = (): void => setOpenMenu('none')
  // A verb opens something else or changes the page under the menu: it starts once the menu's window is gone
  // (planning#1777). A value (speed, quality, jog step) is applied at once, and so is the transport.
  const afterMenu = useAfterClose()
  const toggleMenu = (menu: OpenMenu): void => {
    afterMenu.drop()
    setOpenMenu((m) => (m === menu ? 'none' : menu))
  }

  const layout = playbackBarLayout(
    mode,
    paused,
    // `null` ⟺ no lock on this surface. Derived from the HANDLER, which is the
    // one authority for that — a `liveLocked` with nothing to toggle cannot
    // contradict it.
    onToggleLiveLock === undefined ? null : liveLocked,
    onStepFrame !== undefined,
    record?.active ?? false,
    clipHeld,
  )
  // The pair is drawn once; what it MEANS comes from the layout, so a visible
  // control that does nothing cannot be built out of two disagreeing flags.
  const steppingClips = layout.jogMeans === 'clip'
  // A picker needs a choice: one profile is a label, not a control.
  const qualityOffered = quality !== undefined && quality.options.length > 1
  // …and there is no rate CONTROL on a camera with one rate (`clipRateMenuShown`).
  // The chip's upper line is the speed, shown exactly where a speed is MEANINGFUL
  // (`layout.showRate`): not at the live edge (always 1x, nothing to pick) and not
  // while a selection is armed, where a rate would resume playback and move the
  // playhead the operator is holding still to draw the range. The quality line
  // then stands alone, centred, instead of a speed that does nothing.
  const rateOffered = layout.showRate && clipRateMenuShown(clipControls)
  // Read off `steppingClips` — the SAME statement that a file is on screen
  // which the clip's progress row is drawn from.
  const loopOffered = steppingClips && clipLoop !== undefined
  const recording = record !== undefined && layout.record !== 'hidden' && record.active
  const recordIdle = record !== undefined && layout.record !== 'hidden' && !record.active
  const exportShown = !recording && (loopOffered || record !== undefined)
  const trailing: PlaybackBarTrailing = recording ? 'armed' : exportShown ? 'split' : 'none'

  const badgeShown =
    (autoProfile !== null && autoProfile !== undefined) ||
    (mode !== 'live' && servedTier !== undefined && servedTier !== null)
  const chipOffered = rateOffered || qualityOffered || badgeShown
  const chipInteractive = rateOffered || qualityOffered
  // The jog's step, a third choice in the menu the chip already opens. It never
  // creates the chip (that would move the bar's layout): it rides one that is there,
  // and not while a clip holds the frame, where the pair means prev / next clip.
  const jogLevelOffered = chipInteractive && layout.showJog && !steppingClips
  const jogLevelMs = useJogLevelStore((s) => s.levelMs)
  const setJogLevel = useJogLevelStore((s) => s.setLevel)
  const hydrateJogLevel = useJogLevelStore((s) => s.hydrate)
  useEffect(() => {
    void hydrateJogLevel()
  }, [hydrateJogLevel])

  /**
   * What the ROOM allows (`playback-bar-fit.ts`): the row is one row at fixed
   * points, so the +-10 s jog and then the frame steps (with a clip held: the frame steps only) leave when the sum is
   * wider than the row's own measured width (`ui.width` until it reports).
   */
  // The row's OWN box wins over the scale provider: the stacked camera page has no provider around
  // this bar, so `ui.width` is the 390 pt reference on a 375 pt phone and priced room it did not have.
  const [rowWidth, setRowWidth] = useState<number | null>(null)
  const barWidth = rowWidth ?? ui.width
  const barHost: PlaybackBarHost = {
    chip: chipOffered,
    jog: layout.showJog,
    jogIsClip: steppingClips,
    step: layout.showStep,
    trailing,
  }
  const metrics = playbackBarMetrics(barWidth, barHost)
  const { fit, button } = metrics
  const compact = playbackBarCompact(button)
  const liveWidth = liveSegmentWidth(button)
  const chipWidth = chipSegmentWidth(button)
  // Off-centre (a control kept that centring would cost) the export pill is the compact one.
  const exportFaceWidth = metrics.centred ? liveWidth : EXPORT_FACE
  const exportCaretWidth = metrics.centred ? chipWidth : EXPORT_CARET
  const slots = playbackBarSlotWidths(barHost, metrics)
  /** A shrunk segment still reaches the 44 pt hit target through slop. */
  const segmentSlop = Math.ceil((44 - centreButton(button)) / 2)
  const showJog = layout.showJog && fit.jog
  const showStep = layout.showStep && fit.step
  const gutter = playbackBarGutter(barWidth)

  // The header drops its own quality button exactly while this bar holds it.
  useEffect(() => {
    onQualityMoved?.(qualityOffered)
    return () => onQualityMoved?.(false)
  }, [qualityOffered, onQualityMoved])

  // What the running thing is (a live clip, or a selection to export / delete)
  // is the BINDING's statement, not the layout's: the idle button is the same
  // in both modes and opens a menu either way.
  const captureFlow = record?.kind === 'capture'
  const deleting = record?.kind === 'delete'
  // The record face: one verb is pressed outright, several open a menu.
  // Snapshot lives behind the caret.
  const recordVerbs = record === undefined ? [] : record.menu.filter((action) => action !== 'snapshot')
  const snapshotOffered = record !== undefined && record.menu.includes('snapshot')
  const [trainingAvailable, setTrainingAvailable] = useState(false)
  const trainingOpenRef = useRef<(() => void) | null>(null)
  const trainingEnabled = trainingCollect !== undefined && trainingCollect.enabled && !recording
  const trainingRow = trainingCollect !== undefined && trainingAvailable
  // A held clip hides the record / export VERBS (the loop takes the face), but a
  // snapshot of the frame on screen is still a one-shot the operator may want:
  // the caret menu is always there, so nothing is hidden behind the clip.
  const snapshotUsable = record !== undefined && !record.active && (recordIdle || loopOffered)
  const caretRows = (snapshotOffered ? 1 : 0) + (trainingRow ? 1 : 0)
  // The confirm chip is filled (accent, or danger for a delete) only when it can
  // be pressed and nothing is off; a partial selection or a busy one is outlined.
  const acceptable = record !== undefined && record.canAccept && !record.busy
  const acceptOn =
    acceptable && record !== undefined
      ? record.warn
        ? colors.warning
        : deleting
          ? colors.dangerOn
          : colors.primaryForeground
      : colors.foreground
  const locked = layout.liveLock === 'locked'
  const rateActive = rate !== 1
  // The rows the menu DRAWS, and which of them this camera can actually be
  // played at. Two lists, deliberately: the second is a subset of the first,
  // and the difference is what gets drawn disabled rather than dropped.
  const rateChoices = clipRateChoices(clipControls)
  const stepBackDisabled = clipControlDisabled(clipControls, clipStepBackAllowed(clipControls.controls))
  const scrubbing = scrubDirection !== null
  const primaryLabel = scrubbing
    ? scrubDirection === 'forward'
      ? t('v2.streamBar.scrubForward')
      : t('v2.streamBar.scrubBackward')
    : paused
      ? t('v2.streamBar.play')
      : t('v2.streamBar.pause')

  // The transport is drawn 20% over the side pills (planning#1374).
  const transportButton = centreButton(button)
  const buttonBox = {
    width: transportButton,
    height: transportButton,
    borderRadius: transportButton / 2,
  }
  const playBox = buttonBox

  /** A menu row's own text: the menu's scale, never the bar's fixed points. */
  const menuPad = { paddingHorizontal: ui.space.lg, paddingVertical: ui.space.sm }

  /** The speed rows, ordered by the direction the menu REALLY opened in. */
  const rateRows = (direction: PopoverDirection): React.ReactNode =>
    // Fastest furthest from the chip: a menu opening UPWARD lists the fastest
    // at the top, one flipped DOWNWARD at the bottom (`playbackRateMenuOrder`,
    // which is a function of that direction and of the camera's OWN ladder —
    // never a rate list this file owns).
    playbackRateMenuOrder(direction, rateChoices).map((option) => {
      const active = option === rate
      // The menu is built from this camera's own ladder (`clipRateChoices`); the
      // flag survives because a `pending` answer still draws the legacy ladder,
      // and a rate in THAT list may turn out not to be allowed.
      const unavailable = clipControlDisabled(
        clipControls,
        clipRateAllowed(clipControls.controls, option),
      )
      return (
        <Pressable
          key={option}
          disabled={unavailable}
          onPress={() => {
            hapticTap()
            onSelectRate(option)
            closeMenu()
          }}
          style={[styles.menuItem, menuPad, active ? { backgroundColor: colors.primary } : null, unavailable ? styles.disabled : null]}
          accessibilityRole="menuitem"
          accessibilityState={{ selected: active, disabled: unavailable }}
          accessibilityLabel={formatRateLabel(option)}
          {...(unavailable ? { accessibilityHint: t('v2.playback.rateUnavailable') } : {})}
        >
          <Text
            style={[
              styles.strong,
              TABULAR,
              { fontSize: ui.font.sm, color: active ? colors.primaryForeground : colors.foreground },
            ]}
          >
            {formatRateLabel(option)}
          </Text>
        </Pressable>
      )
    })
  // No note at the foot of the list: the menu is built from this camera's own
  // ladder, so there are no dead rows to explain. `clipRateChoices`.

  /** A verb row in a menu: icon + its own accessibility label as text. */
  const verbRow = (
    key: string,
    label: string,
    icon: React.ReactNode,
    onPress: () => void,
    testID?: string,
    disabled = false,
  ): React.ReactNode => (
    <Pressable
      key={key}
      {...(testID === undefined ? {} : { testID })}
      disabled={disabled}
      onPress={() => {
        hapticTap()
        afterMenu.closeThen(closeMenu, onPress)
      }}
      style={[styles.menuItem, styles.menuVerb, menuPad, { gap: ui.space.sm }, disabled ? styles.disabled : null]}
      accessibilityRole="menuitem"
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
    >
      {icon}
      <Text numberOfLines={1} style={{ fontSize: ui.font.sm, color: colors.foreground }}>
        {label}
      </Text>
    </Pressable>
  )

  const recordActionLabel = (action: RecordMenuAction): string => t(`v2.recordMenu.${action}`)

  /** The icon a record menu entry wears. */
  const recordActionIcon = (action: RecordMenuAction): React.ReactNode => {
    switch (action) {
      case 'snapshot':
        return <Camera size={ui.glyph.chip} color={colors.foreground} />
      case 'selectExport':
        return <Clapperboard size={ui.glyph.chip} color={colors.foreground} />
      case 'deleteRecording':
        return <Trash2 size={ui.glyph.chip} color={colors.danger} />
      case 'recordLive':
        return <View style={[styles.recDot, { backgroundColor: colors.danger }]} />
    }
  }

  /** The record face's menu when it has several verbs (export, delete, …). */
  const recordRows = (): React.ReactNode =>
    record === undefined
      ? null
      : recordVerbs.map((action) =>
          verbRow(
            action,
            recordActionLabel(action),
            recordActionIcon(action),
            () => record.onMenuAction(action),
            `${RECORD_TEST_ID}-${action}`,
          ),
        )

  /** The caret's menu: Snapshot, and Training export. */
  const exportRows = (): React.ReactNode => (
    <>
      {record !== undefined && snapshotOffered
        ? verbRow(
            'snapshot',
            t('v2.recordMenu.snapshot'),
            recordActionIcon('snapshot'),
            () => record.onMenuAction('snapshot'),
            `${RECORD_TEST_ID}-snapshot`,
            !snapshotUsable,
          )
        : null}
      {trainingRow
        ? verbRow(
            'training',
            t('v2.theater.training.addFrame', 'Add frame to collection'),
            <GraduationCap size={ui.glyph.chip} color={colors.foreground} />,
            () => trainingOpenRef.current?.(),
            TRAINING_ROW_TEST_ID,
            !trainingEnabled,
          )
        : null}
    </>
  )

  /**
   * What the chip's lower line says: the CHOICE (Auto, High, …), with the
   * stream actually SERVED named in the menu and the spoken label — the same
   * data, wording and warm colour logic the badge under Play used to carry.
   * `pending` is an ellipsis, never a guessed rung; a fixed choice served as
   * itself says nothing more.
   */
  const chipSpec = ((): ChipSpec => {
    const choice = quality?.label ?? null
    const served = (text: string | null, degraded: boolean, label: string): ChipSpec => ({
      line: choice ?? text,
      served: text,
      degraded,
      label: choice === null ? label : `${choice}. ${label}`,
    })
    // `auto` pinned to `low` on a remote route: say so, whatever else is known.
    if (quality?.clamped === true) {
      const remote = t('v2.theater.qualityRemoteLow')
      return { line: choice, served: remote, degraded: true, label: `${choice ?? ''} · ${remote}` }
    }
    if (quality?.reduced !== undefined) return served(quality.reduced, true, quality.reduced)
    if (autoProfile !== null && autoProfile !== undefined) {
      return served(
        autoProfileBadgeText(autoProfile, (tier) => t(`v2.playback.tier.${tier}`)),
        false,
        autoProfile.state === 'known'
          ? t('v2.playback.autoProfile', {
              tier: t(`v2.playback.tier.${autoProfile.profile}`),
              resolution: autoProfileResolutionSuffix(autoProfile.heightPx),
            })
          : t('v2.playback.autoProfilePending'),
      )
    }
    if (mode !== 'live' && servedTier !== undefined && servedTier !== null) {
      const same = servedTier.profile === servedTier.requested
      const servedWord = t(`v2.playback.tier.${servedTier.profile}`)
      return served(
        quality?.value === 'auto' || !same || choice === null ? servedWord : null,
        !same,
        same
          ? t('v2.playback.servedTier', { tier: servedWord })
          : t('v2.playback.servedTierDegraded', {
              served: servedWord,
              requested: t(`v2.playback.tier.${servedTier.requested}`, {
                defaultValue: servedTier.requested,
              }),
            }),
      )
    }
    return { line: choice, served: null, degraded: false, label: choice }
  })()

  /** The menu's quality section: the header's options, its handler, one row each. */
  const qualityRows = (): React.ReactNode =>
    quality?.options.map((option) => {
      const active = option.value === quality.value
      return (
        <Pressable
          key={option.value}
          testID={`${QUALITY_OPTION_TEST_ID}-${option.value}`}
          onPress={() => {
            hapticTap()
            quality.onSelect(option.value)
            closeMenu()
          }}
          style={[styles.menuItem, menuPad, active ? { backgroundColor: colors.primary } : null]}
          accessibilityRole="menuitem"
          accessibilityState={{ selected: active }}
          accessibilityLabel={option.label}
        >
          <Text
            style={[
              styles.strong,
              { fontSize: ui.font.sm, color: active ? colors.primaryForeground : colors.foreground },
            ]}
          >
            {option.label}
          </Text>
        </Pressable>
      )
    })

  /** A small caption over a menu section. */
  const sectionHeader = (key: string, text: string, tone?: string): React.ReactNode => (
    <Text
      key={key}
      numberOfLines={1}
      style={[styles.menuHeader, { fontSize: ui.font.xs, paddingHorizontal: ui.space.lg, color: tone ?? colors.foregroundMuted }]}
    >
      {text}
    </Text>
  )

  /** The jog-level rows, shortest step first (the order of the levels themselves). */
  const jogLevelRows = (): React.ReactNode =>
    JOG_LEVELS_MS.map((level) => {
      const active = level === jogLevelMs
      const label = t(JOG_SPAN_KEYS[level])
      return (
        <Pressable
          key={level}
          testID={`${JOG_LEVEL_OPTION_TEST_ID}-${level}`}
          onPress={() => {
            hapticTap()
            setJogLevel(level)
            closeMenu()
          }}
          style={[styles.menuItem, menuPad, active ? { backgroundColor: colors.primary } : null]}
          accessibilityRole="menuitem"
          accessibilityState={{ selected: active }}
          accessibilityLabel={label}
        >
          <Text
            style={[
              styles.strong,
              TABULAR,
              { fontSize: ui.font.sm, color: active ? colors.primaryForeground : colors.foreground },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      )
    })

  /** The chip's one menu: speed, quality, and the jog step — speed furthest from the chip. */
  const chipRows = (direction: PopoverDirection): React.ReactNode => {
    const jogSection = jogLevelOffered ? (
      <React.Fragment key="jog">
        {sectionHeader('jog-h', t('v2.playback.jogLevel'))}
        {jogLevelRows()}
      </React.Fragment>
    ) : null
    const speed = rateOffered ? (
      <React.Fragment key="speed">
        {sectionHeader('speed-h', t('v2.playback.speed'))}
        {rateRows(direction)}
      </React.Fragment>
    ) : null
    const qualitySection = qualityOffered ? (
      <React.Fragment key="quality">
        {sectionHeader(
          'quality-h',
          chipSpec.served === null ? t('v2.theater.quality', 'Quality') : `${t('v2.theater.quality', 'Quality')} · ${chipSpec.served}`,
          chipSpec.degraded ? colors.warning : undefined,
        )}
        {qualityRows()}
      </React.Fragment>
    ) : null
    // Speed sits furthest from the chip whichever way the menu opened, the jog
    // step nearest to it; a divider between the sections that are there.
    const upward = [speed, qualitySection, jogSection].filter((section) => section !== null)
    const sections = direction === 'up' ? upward : [...upward].reverse()
    return (
      <>
        {sections.map((section, i) => (
          // eslint-disable-next-line react/no-array-index-key -- a fixed, ordered list of at most three sections
          <React.Fragment key={i}>
            {i > 0 ? <View style={[styles.menuDivider, { backgroundColor: colors.border }]} /> : null}
            {section}
          </React.Fragment>
        ))}
      </>
    )
  }

  /** The chip's accessible name: the speed and the quality, together. */
  const chipLabel = [
    rateOffered ? `${t('v2.playback.speed')}: ${formatRateLabel(rate)}` : null,
    chipSpec.label,
  ]
    .filter((part): part is string => part !== null)
    .join('. ')

  const chipTone = chipSpec.degraded ? colors.warning : colors.foregroundMuted
  const chipBody = (
    <View style={styles.chipText}>
      {rateOffered ? (
        <Text
          numberOfLines={1}
          style={[styles.strong, TABULAR, { fontSize: CHIP_FONT, color: rateActive ? colors.primary : colors.foreground }]}
        >
          {formatRateLabel(rate)}
        </Text>
      ) : null}
      {chipSpec.line === null ? null : (
        <Text
          numberOfLines={1}
          style={[
            styles.strong,
            rateOffered
              ? { fontSize: CHIP_SUB_FONT, color: chipTone }
              : { fontSize: CHIP_FONT, color: chipSpec.degraded ? colors.warning : colors.foreground },
          ]}
        >
          {chipSpec.line}
        </Text>
      )}
    </View>
  )

  /** LIVE (or go-live): the left half of the glass group. */
  const liveSegment = ((): React.ReactNode => {
    // The member wears its colour as the group's ONE accent member
    // (`glassAccentPaint`): a wash of it over the glass, the colour as ink.
    const accent = glassAccentPaint(
      layout.leading === 'goLive' ? colors.danger : locked ? colors.primary : paint('live'),
    )
    // Shrunk buttons leave no room for the word: the live icon stands in for it.
    const word = compact ? (
      <Radio size={12} color={accent.ink} />
    ) : (
      <Text numberOfLines={1} style={[styles.strong, { color: accent.ink, fontSize: TYPOGRAPHY.size.xs }]}>
        {t('v2.theater.live')}
      </Text>
    )
    const lockSize = compact ? 10 : 12
    const box = [
      styles.liveSegment,
      { width: liveWidth, height: BAR_BUTTON, borderRadius: BAR_BUTTON / 2, backgroundColor: accent.wash },
    ]
    if (layout.leading === 'goLive') {
      return (
        /* leading:goLive */
        <Pressable
          onPress={() => {
            hapticTap()
            onGoLive()
          }}
          style={box}
          hitSlop={hitSlopFor(button)}
          accessibilityRole="button"
          accessibilityLabel={restartLabel ?? t('v2.theater.goToLive')}
        >
          {restartLabel !== undefined ? (
            // A clip has no live edge: the slot is "from the top", an icon only
            // (the segment is 40pt wide), named for assistive tech.
            <RotateCcw size={lockSize + 2} color={accent.ink} />
          ) : (
            <>
              <ArrowUp size={lockSize} color={accent.ink} />
              {word}
            </>
          )}
        </Pressable>
      )
    }
    if (onToggleLiveLock === undefined) {
      // ABSENT rather than greyed out: the badge states the mode and offers
      // nothing, because there is nothing here it could offer.
      return (
        /* leading:liveBadge, no lock binding */
        <View style={box} accessibilityRole="text" accessibilityLabel={t('v2.theater.live')}>
          {word}
        </View>
      )
    }
    return (
      /* leading:liveBadge + lock */
      <Pressable
        onPress={() => {
          hapticTap()
          onToggleLiveLock()
        }}
        style={box}
        hitSlop={hitSlopFor(button)}
        accessibilityRole="button"
        accessibilityState={{ selected: locked }}
        accessibilityLabel={locked ? t('v2.theater.liveLockOn') : t('v2.theater.liveLockOff')}
      >
        {word}
        {locked ? <Lock size={lockSize} color={accent.ink} /> : <LockOpen size={lockSize} color={accent.ink} />}
      </Pressable>
    )
  })()

  const leftGroup = (
    <View style={[styles.group, { height: GROUP_HEIGHT, borderRadius: GROUP_RADIUS }]}>
      <GlassSurface fill radius={GROUP_RADIUS} shadow pointerEvents="none" />
      {liveSegment}
      {chipOffered ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
      {chipOffered ? (
        <View style={[styles.anchor, { width: chipWidth }]}>
          {chipInteractive ? (
            <Pressable
              ref={chipAnchorRef}
              testID={CHIP_TEST_ID}
              onPress={() => toggleMenu('chip')}
              style={[styles.chipSegment, { width: chipWidth, height: BAR_BUTTON }]}
              hitSlop={hitSlopFor(button)}
              accessibilityRole="button"
              accessibilityState={{ expanded: openMenu === 'chip' }}
              accessibilityLabel={chipLabel}
            >
              {chipBody}
            </Pressable>
          ) : (
            <View
              testID={CHIP_TEST_ID}
              style={[styles.chipSegment, { width: chipWidth, height: BAR_BUTTON }]}
              accessibilityRole="text"
              accessibilityLabel={chipLabel}
            >
              {chipBody}
            </View>
          )}
        </View>
      ) : null}
    </View>
  )

  const jogButton = (dir: 'back' | 'forward'): React.ReactNode => {
    const clip = steppingClips
    const missing = clip && (dir === 'back' ? onClipPrev === null : onClipNext === null)
    const Glyph = clip
      ? dir === 'back'
        ? SkipBack
        : SkipForward
      : dir === 'back'
        ? RotateCcw
        : RotateCw
    return (
      <GlassPressable
        onPress={() => {
          if (clip) (dir === 'back' ? onClipPrev : onClipNext)?.()
          else (dir === 'back' ? onJogBack : onJogForward)()
        }}
        disabled={missing}
        style={[styles.centred, buttonBox, missing ? styles.disabled : null]}
        hitSlop={segmentSlop}
        label={
          clip
            ? dir === 'back'
              ? t('v2.clips.previousClip')
              : t('v2.clips.nextClip')
            : t(dir === 'back' ? 'v2.playback.jogBack' : 'v2.playback.jogForward', {
                span: t(JOG_SPAN_KEYS[jogLevelMs]),
              })
        }
      >
        <Glyph size={CENTRE_GLYPH} color={colors.foreground} />
        {clip ? null : (
          <View pointerEvents="none" style={styles.jogBadgeBox}>
            <Text testID={JOG_BADGE_TEST_ID} style={[styles.jogBadge, TABULAR, { color: colors.foreground, fontSize: JOG_BADGE_FONT, lineHeight: JOG_BADGE_FONT + 2 }]}>
              {jogLevelBadge(jogLevelMs)}
            </Text>
          </View>
        )}
      </GlassPressable>
    )
  }

  const stepButton = (dir: 1 | -1): React.ReactNode => {
    const back = dir === -1
    // A forward-only transport never kept the frames behind the picture:
    // DISABLED and still drawn, so the pair does not read as a control this
    // app never built (D62).
    const disabled = back && stepBackDisabled
    return (
      <GlassPressable
        onPress={() => onStepFrame?.(dir)}
        disabled={disabled}
        style={[styles.centred, buttonBox, disabled ? styles.disabled : null]}
        hitSlop={segmentSlop}
        label={back ? t('v2.playback.prevFrame') : t('v2.playback.nextFrame')}
        hint={disabled ? t('v2.playback.stepBackUnavailable') : undefined}
      >
        {back ? (
          <StepBack size={CENTRE_GLYPH} color={colors.foreground} />
        ) : (
          <StepForward size={CENTRE_GLYPH} color={colors.foreground} />
        )}
      </GlassPressable>
    )
  }

  const playButton = (
    <View style={[playBox, styles.primaryAnchor]}>
      {/* During a drag this disc stops being a control and becomes the readout
          of which way the scrub is going. It is DISABLED while it does: the
          finger is on the timeline, so a press here is a stray touch. */}
      <Pressable
        onPress={() => {
          hapticTap()
          onTogglePause()
        }}
        disabled={scrubbing}
        style={[styles.centred, playBox, { backgroundColor: colors.primary }]}
        hitSlop={hitSlopFor(transportButton)}
        accessibilityRole="button"
        accessibilityState={{ disabled: scrubbing }}
        accessibilityLabel={primaryLabel}
      >
        {scrubDirection === 'forward' ? (
          <FastForward size={CENTRE_GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        ) : scrubDirection === 'backward' ? (
          <Rewind size={CENTRE_GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        ) : paused ? (
          <Play size={CENTRE_GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        ) : (
          <Pause size={CENTRE_GLYPH} color={colors.primaryForeground} fill={colors.primaryForeground} />
        )}
      </Pressable>
      {loading || faulted ? (
        // AROUND the button, not inside it and not beside it. A FAILING stream
        // rings the same button in the danger colour; the reason and the retry
        // live in the fault notice docked under this bar.
        <TransportSpinnerRing size={transportButton} color={faulted ? colors.danger : colors.primary} />
      ) : null}
    </View>
  )

  // ONE glass pill: the jog outside, the frame steps either side of Play.
  const centreHeight = centreGroupHeight(button)
  const centreEl = (
    <View style={[styles.group, { height: centreHeight, borderRadius: centreHeight / 2 }]}>
      <GlassSurface fill radius={centreHeight / 2} shadow pointerEvents="none" />
      {showJog ? jogButton('back') : null}
      {showStep ? stepButton(-1) : null}
      {playButton}
      {showStep ? stepButton(1) : null}
      {showJog ? jogButton('forward') : null}
    </View>
  )

  /** Accept with its duration: two segments wide, filled when it can be pressed. */
  const acceptSegment = (r: RecordControlBinding): React.ReactNode => (
    <CaptureSegment
      span={2}
      segment={button}
      testID={RECORD_ACCEPT_TEST_ID}
      disabled={!r.canAccept || r.busy}
      onPress={() => {
        hapticTap()
        r.onAccept()
      }}
      fill={
        acceptable
          ? r.warn
            ? { backgroundColor: colors.surfaceHover }
            : deleting
              ? { backgroundColor: colors.danger }
              : { backgroundColor: colors.primary }
          : undefined
      }
      label={
        captureFlow
          ? t('v2.theater.keepClip')
          : deleting
            ? t('v2.deleteSelection.confirmA11y', { span: r.spanLabel })
            : t(r.warn ? 'v2.exportSelection.savePartialA11y' : 'v2.exportSelection.saveA11y', {
                span: r.spanLabel,
              })
      }
    >
      {deleting ? (
        <Trash2 size={ui.glyph.chip} color={acceptOn} />
      ) : captureFlow ? (
        <Check size={ui.glyph.chip} color={acceptOn} />
      ) : (
        <Download size={ui.glyph.chip} color={acceptOn} />
      )}
      <Text numberOfLines={1} style={[styles.strong, TABULAR, { fontSize: ui.font.sm, color: acceptOn }]}>
        {/* No verb: the icon and the colour say which act, the figure says how
            much (the full meaning is the accessibility label). */}
        {captureFlow ? r.durationLabel : r.spanLabel}
      </Text>
    </CaptureSegment>
  )

  /** The export split button's face: Record — or the clip loop while a clip is held. */
  const exportFace = ((): React.ReactNode => {
    if (loopOffered && clipLoop !== undefined) {
      return (
        <Pressable
          onPress={() => {
            hapticTap()
            clipLoop.onToggle()
          }}
          style={[styles.face, { width: exportFaceWidth, backgroundColor: clipLoop.enabled ? colors.primary : undefined }]}
          hitSlop={hitSlopFor(button)}
          accessibilityRole="button"
          accessibilityState={{ selected: clipLoop.enabled }}
          accessibilityLabel={clipLoop.enabled ? t('v2.clips.loopOn') : t('v2.clips.loopOff')}
        >
          <Repeat size={ui.glyph.chip} color={clipLoop.enabled ? colors.primaryForeground : colors.foreground} />
        </Pressable>
      )
    }
    if (record === undefined) return null
    const only = recordVerbs.length === 1 ? recordVerbs[0] : undefined
    return (
      <View ref={recordAnchorRef} style={[styles.anchor, { width: exportFaceWidth }]}>
        <Pressable
          testID={RECORD_TEST_ID}
          disabled={!recordIdle || recordVerbs.length === 0}
          onPress={() => {
            hapticTap()
            if (only !== undefined) record.onMenuAction(only)
            else toggleMenu('record')
          }}
          style={[styles.face, { width: exportFaceWidth }, !recordIdle || recordVerbs.length === 0 ? styles.disabled : null]}
          hitSlop={hitSlopFor(button)}
          accessibilityRole="button"
          accessibilityState={{
            disabled: !recordIdle || recordVerbs.length === 0,
            ...(recordVerbs.length > 1 ? { expanded: openMenu === 'record' } : {}),
          }}
          accessibilityLabel={only !== undefined ? recordActionLabel(only) : t('v2.recordMenu.open')}
        >
          <View style={[styles.recDot, { backgroundColor: colors.danger }]} />
        </Pressable>
      </View>
    )
  })()

  const trailingEl = recording && record !== undefined ? (
    <CaptureBlock>
      {/* Discard first (left of Accept): the destructive-but-safe one is the one
          a thumb reaches by accident, and here that is the one that keeps
          nothing. */}
      <CaptureSegment
        first
        segment={button}
        testID={RECORD_DISCARD_TEST_ID}
        onPress={() => {
          hapticTap()
          record.onDiscard()
        }}
        label={captureFlow ? t('v2.theater.discardClip') : t('v2.exportSelection.discard')}
      >
        <X size={ui.glyph.chip} color={colors.foreground} />
      </CaptureSegment>
      {acceptSegment(record)}
    </CaptureBlock>
  ) : exportShown ? (
    <View style={[styles.group, { height: GROUP_HEIGHT, borderRadius: GROUP_RADIUS }]}>
      <GlassSurface fill radius={GROUP_RADIUS} shadow pointerEvents="none" />
      {exportFace}
      {caretRows > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
      {caretRows > 0 ? (
        <View ref={exportAnchorRef} style={[styles.anchor, { width: exportCaretWidth }]}>
          <Pressable
            testID={EXPORT_MORE_TEST_ID}
            disabled={!snapshotUsable && !trainingEnabled}
            onPress={() => {
              hapticTap()
              toggleMenu('export')
            }}
            style={[
              styles.caret,
              { width: exportCaretWidth },
              !snapshotUsable && !trainingEnabled ? styles.disabled : null,
            ]}
            hitSlop={hitSlopFor(button)}
            accessibilityRole="button"
            accessibilityState={{ expanded: openMenu === 'export', disabled: !snapshotUsable && !trainingEnabled }}
            accessibilityLabel={t('v2.recordMenu.exportMore')}
          >
            <ChevronDown size={14} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      ) : null}
    </View>
  ) : (
    <View />
  )

  const rows = (
    <>
      {/* ONE row: the transport sits at the row's exact centre because the
          two side slots are the SAME width (`playbackBarSlotWidth`: the wider of the two groups
          drawn), so `space-between` leaves the transport at the row's middle whatever either
          side holds. An empty trailing slot still holds its width. */}
      {hidden ? null : (
        <View
          onLayout={(e) => {
            const next = e.nativeEvent.layout.width
            if (next > 0) setRowWidth((current) => (current !== null && Math.abs(current - next) < 1 ? current : next))
          }}
          style={[
            styles.row,
            { paddingHorizontal: gutter, paddingVertical: ui.space.sm },
          ]}
        >
          <View
            testID={SLOT_START_TEST_ID}
            style={[styles.slot, styles.slotStart, { width: slots.start }]}
          >
            {leftGroup}
          </View>
          {centreEl}
          <View
            testID={SLOT_END_TEST_ID}
            style={[styles.slot, styles.slotEnd, { width: slots.end }]}
          >
            {trailingEl}
          </View>
        </View>
      )}
      {/* The menus live here and not beside their buttons: a button that is swapped out (recording starts, the chip
          goes) would take its menu's Modal off the screen while still visible (planning#1777). */}
      <PlaybackBarPopover open={openMenu === 'chip' && chipOffered} onClose={closeMenu} onClosed={afterMenu.run} anchorRef={chipAnchorRef}>
        {chipRows}
      </PlaybackBarPopover>
      <PlaybackBarPopover open={openMenu === 'record' && recordIdle} onClose={closeMenu} onClosed={afterMenu.run} anchorRef={recordAnchorRef}>
        {recordRows}
      </PlaybackBarPopover>
      <PlaybackBarPopover open={openMenu === 'export'} onClose={closeMenu} onClosed={afterMenu.run} anchorRef={exportAnchorRef}>
        {exportRows}
      </PlaybackBarPopover>
      {/* The training sheet has no trigger of its own: the caret's menu row opens it. */}
      {trainingCollect?.render({
        appearance: 'hidden',
        enabled: trainingEnabled,
        openRef: trainingOpenRef,
        onAvailable: setTrainingAvailable,
      })}
      {/* The clip's own track, under the transport row, from the SAME flag that
          turned the jog pair into prev/next: one statement that a file is on
          screen, read twice. */}
      {!hidden && steppingClips && clipProgress !== undefined ? <ClipProgressBar {...clipProgress} /> : null}
    </>
  )

  // Over the video the glass is a BACKGROUND layer, not the parent of the rows:
  // a surface that clips would cut off the menus, which open upward as
  // children of this bar on a device.
  if (overlay) {
    return (
      <View
        style={hidden ? styles.putAway : [styles.container, styles.overlayContainer]}
        accessibilityRole="toolbar"
        accessibilityLabel={t('v2.theater.playbackBar')}
      >
        {hidden ? null : (
          <Animated.View entering={dock.entering} exiting={dock.exiting} style={styles.dockGlass} pointerEvents="none">
            <GlassSurface fill radius={OVERLAY_RADIUS} shadow={false} pointerEvents="none" />
          </Animated.View>
        )}
        {rows}
      </View>
    )
  }

  return (
    <View
      style={hidden ? styles.putAway : [styles.container, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
      accessibilityRole="toolbar"
      accessibilityLabel={t('v2.theater.playbackBar')}
    >
      {rows}
    </View>
  )
}

const styles = StyleSheet.create({
  /** A bar put away takes no room in the column. */
  putAway: { position: 'absolute' },
  // The overlay bar's glass layer: the bar's own box, behind its rows.
  dockGlass: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  /** The jog level drawn inside the ↺ / ↻ icon: the icon's own box, no layout of its own. */
  jogBadgeBox: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  jogBadge: { fontWeight: '700' },
  /** A control with nowhere to go — drawn, and visibly not pressable. */
  disabled: { opacity: 0.35 },
  /** Docked over video: no hairline, a gap to the drawer's edge. */
  overlayContainer: { borderBottomWidth: 0, margin: 8 },
  container: {
    borderBottomWidth: 1,
    // The dropdowns overlap the body, which is a later sibling in the column:
    // without an explicit rank the body paints over the menu. The menu's own
    // anchor carries a higher rank for the siblings INSIDE this container (the
    // clip progress track), which this rank does not reach.
    zIndex: 15,
    elevation: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  /** One of the two EQUAL side slots that pin the transport to the row's centre. */
  slot: { flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
  slotStart: { justifyContent: 'flex-start' },
  slotEnd: { justifyContent: 'flex-end' },
  /** A glass segmented group: the segments side by side over a glass fill. */
  group: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: GLASS_BAR.padX,
  },
  /** The hairline between two sub-groups of a pill (`GLASS_BAR.divider`). */
  divider: {
    width: StyleSheet.hairlineWidth,
    height: GLASS_BAR.divider.height,
    marginHorizontal: GLASS_BAR.divider.marginX,
  },
  centred: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  strong: {
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  /** The slot is the positioning context for the ring drawn around it. */
  primaryAnchor: { position: 'relative' },
  /** The positioning context of a menu, ranked above the clip's own track. */
  anchor: {
    position: 'relative',
    height: BAR_BUTTON,
    zIndex: 20,
    elevation: 20,
  },
  liveSegment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    flexShrink: 0,
  },
  chipSegment: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** The chip's two short lines: the speed, and the quality under it. */
  chipText: { alignItems: 'center', justifyContent: 'center' },
  face: {
    height: BAR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caret: {
    height: BAR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuItem: {
    alignItems: 'center',
    borderRadius: MENU.rowRadius,
  },
  /** A verb in a menu: icon then label, left-aligned. */
  menuVerb: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  menuHeader: {
    fontWeight: '700',
    letterSpacing: 0.4,
    paddingTop: 4,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 2,
  },
  recDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
})
