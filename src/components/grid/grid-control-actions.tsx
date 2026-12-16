/**
 * grid-control-actions — the wall toolbar's controls as descriptors.
 *
 * Moved out of `GridControlBar` so the SET is one list that can be tested and
 * reasoned about apart from where it is drawn: pause · AUDIO (combinable
 * multiselect popover) · quality (popover) · layout (popover) · OVERLAY MENU
 * (the single view's overlay set for every tile, via `GridMenuPanel`) · active-only · timeline clock · fullscreen · toolbar
 * position · share · edit.
 *
 * Each action carries a `group`, and the bar draws a divider where it changes:
 * `transport` (what plays), `view` (what the wall shows), `manage` (the page
 * and the toolbar itself).
 *
 * Not on a wall, on purpose: PiP (one system window for N videos), record /
 * export and clip capture (they need one source), the date picker and zone
 * drawing (one picture). Snapshot is per TILE — a frame of ONE camera.
 */
import React from 'react'
import { Text } from 'react-native'
import type { TFunction } from 'i18next'
import {
  Play, Pause, Volume2, VolumeX, Gauge, LayoutGrid, Layers, Filter, Pencil, Share2, Clock,
  Maximize2, Minimize2, PanelLeft, Plus,
} from '../../lib/icons.js'
import { hapticTap, hapticAction } from '../../lib/haptics.js'
import type { ColorTokens } from '../../theme/tokens.js'
import {
  ControlBarOption,
  ControlBarLeadRow,
  ControlBarDivider,
  type ControlBarAction,
} from '../camera/FloatingControlBar.js'
import { SPACING } from '../../theme/tokens.js'
import { GridMenuPanel } from './GridMenuPanel.js'
import type { GridLayout, GridQuality, GridHighlightSettings } from '../../store/grid-store.js'
import { QUALITY_ORDER, qualityLabelKey } from '../camera/stream-quality-labels.js'
import type { OverlayConfig } from '../camera/overlay/overlay-config.js'
import type { OverlayPosition } from '../camera/overlay/overlay-position.js'
import { highlightBorderEnabled } from '../camera/overlay/highlight-border.js'
import { TOOLBAR_POSITIONS, type ToolbarPosition } from '../../grid/grid-toolbar-placement.js'

interface CameraRow {
  readonly id: number
  readonly name: string
}

export interface GridActionsInput {
  /** Opens the grid builder. Optional — hidden for ad-hoc (unpersisted) grids. */
  readonly onEdit?: () => void
  /** Saves the grid on screen as an own grid. Present only for a derived or ad-hoc grid. */
  readonly onSaveAs?: () => void
  /** True if ANY tile is paused (mass button shows Play → resumes all). */
  readonly anyPaused: boolean
  readonly onTogglePause: () => void
  /** Cameras for the audio multiselect (combinable audio). */
  readonly cameras: readonly CameraRow[]
  readonly audioOnIds: ReadonlySet<number>
  readonly onToggleAudio: (deviceId: number) => void
  /** True if ANY camera has audio on (master row shows Mute all → mutes all). */
  readonly anyAudioOn: boolean
  readonly onToggleMassAudio: () => void
  readonly quality: GridQuality
  readonly onSelectQuality: (q: GridQuality) => void
  readonly layout: GridLayout
  readonly onSelectLayout: (l: GridLayout) => void
  /** Custom sizes (planning#1258): present on every wall that can be sized (not
   *  Motion, not an ad-hoc wall). Adds the Custom layout, whose choice — and the
   *  "Edit layout" row beside it — start the in-place size editor on the wall. */
  readonly onEditSpans?: () => void
  /** This grid's copy of the single view's overlay document + its writer —
   *  the ONE Overlay menu (elements, positions, box layers). */
  readonly overlay: OverlayConfig
  readonly onChangeOverlay: (next: OverlayConfig) => void
  /** Where the viewing device's pill sits on the WHOLE wall (one per grid). */
  readonly deviceInfo: OverlayPosition
  readonly onChangeDeviceInfo: (next: OverlayPosition) => void
  /** PERSISTED per-grid highlight triggers + patcher (edited in the same menu). */
  readonly highlightSettings: GridHighlightSettings
  readonly onSetHighlightSettings: (patch: Partial<GridHighlightSettings>) => void
  readonly activeOnly: boolean
  readonly onToggleActiveOnly: () => void
  /** Opens the share-builder dialog (standalone frozen-view link). Optional —
   *  hidden when the surface can't share (e.g. no server URL yet). */
  readonly onShare?: () => void
  /**
   * The clock button: is the timeline's chrome drawn?
   *
   * Absent ⟺ no button, which is a phone: this page mounts no timeline below
   * the page has no timeline to draw (the clock appears once the page can scrub), so there is nothing to
   * show or hide and a control that does nothing is worse than a missing one.
   *
   * It does NOT mount and unmount the timeline: the wall is the timeline's
   * child, so unmounting would re-parent every tile and re-dial every peer;
   * `onToggleTimeline` flips a hidden STATE of a host that stays mounted
   * (`TheaterTimelineProps.chromeHidden`).
   */
  readonly timelineOn?: boolean
  readonly onToggleTimeline?: () => void
  /** Fullscreen, where it works without native code (the web's Fullscreen
   *  API). Absent ⇒ no button: a control with nothing to do is not drawn. */
  readonly fullscreen?: { readonly on: boolean; readonly onToggle: () => void }
  /** Where the toolbar sits on this device, and the pick. Absent ⇒ no button
   *  (the docked host has no placement to choose). */
  readonly toolbarPosition?: ToolbarPosition
  readonly onSelectToolbarPosition?: (position: ToolbarPosition) => void
}

interface Option<T> {
  readonly value: T
  readonly label: string
}
const LAYOUT_OPTIONS: readonly Option<GridLayout>[] = [
  { value: 'auto', label: 'auto' }, // drawn through v2.gridControls.layoutAuto
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
]
/**
 * The badge letter per tier — one entry per member of the SYSTEM enum plus
 * `auto`, so a tier added upstream is a type error here rather than a blank
 * chip. The tiers themselves and their order come from `QUALITY_ORDER`, and
 * their names from `qualityLabelKey`.
 */
const QUALITY_BADGE: Record<GridQuality, string> = { auto: 'A', high: 'H', mid: 'M', low: 'L' }

const POSITION_LABEL: Record<ToolbarPosition, string> = {
  auto: 'v2.gridBar.positionAuto',
  left: 'v2.gridBar.positionLeft',
  right: 'v2.gridBar.positionRight',
  top: 'v2.gridBar.positionTop',
  bottom: 'v2.gridBar.positionBottom',
}

export function buildGridControlActions(
  input: GridActionsInput,
  t: TFunction,
  colors: ColorTokens,
): readonly ControlBarAction[] {
  const {
    anyPaused, audioOnIds, cameras, quality, layout,
  } = input

  return [
    {
      key: 'pause',
      group: 'transport',
      icon: anyPaused ? Play : Pause,
      tip: anyPaused ? t('v2.gridBar.playAll') : t('v2.gridBar.pauseAll'),
      onPress: () => { hapticAction(); input.onTogglePause() },
    },
    {
      key: 'audio',
      group: 'transport',
      icon: audioOnIds.size > 0 ? Volume2 : VolumeX,
      tip: t('v2.gridBar.audio'),
      badge: audioOnIds.size > 0 ? String(audioOnIds.size) : undefined,
      panelScroll: true,
      panel: () =>
        cameras.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 13, padding: SPACING.sm }}>—</Text>
        ) : (
          <>
            <ControlBarLeadRow
              icon={input.anyAudioOn ? VolumeX : Volume2}
              label={input.anyAudioOn ? t('v2.gridBar.muteAll') : t('v2.gridBar.unmuteAll')}
              onPress={() => { hapticAction(); input.onToggleMassAudio() }}
            />
            <ControlBarDivider />
            {cameras.map((c) => (
              <ControlBarOption
                key={c.id}
                label={c.name}
                selected={audioOnIds.has(c.id)}
                onPress={() => { hapticTap(); input.onToggleAudio(c.id) }}
              />
            ))}
          </>
        ),
    },
    {
      key: 'quality',
      group: 'transport',
      icon: Gauge,
      tip: t('v2.gridBar.quality'),
      badge: QUALITY_BADGE[quality],
      panel: (close) => (
        <>
          {QUALITY_ORDER.map((tier) => (
            <ControlBarOption
              key={tier}
              label={t(qualityLabelKey(tier))}
              selected={tier === quality}
              onPress={() => { hapticTap(); input.onSelectQuality(tier); close() }}
            />
          ))}
        </>
      ),
    },
    {
      key: 'layout',
      group: 'view',
      icon: LayoutGrid,
      tip: t('v2.gridBar.layout'),
      badge: layout === 'auto' ? 'A' : layout === 'custom' ? 'C' : String(layout),
      panel: (close) => (
        <>
          {LAYOUT_OPTIONS.map((o) => (
            <ControlBarOption
              key={String(o.value)}
              label={o.value === 'auto' ? t('v2.gridControls.layoutAuto') : o.label}
              selected={o.value === layout}
              onPress={() => { hapticTap(); input.onSelectLayout(o.value); close() }}
            />
          ))}
          {input.onEditSpans ? (
            <>
              <ControlBarOption
                label={t('v2.gridControls.layoutCustom')}
                selected={layout === 'custom'}
                onPress={() => { hapticTap(); close(); input.onEditSpans?.() }}
              />
              {layout === 'custom' ? (
                <>
                  <ControlBarDivider />
                  <ControlBarLeadRow
                    icon={Maximize2}
                    label={t('v2.gridBar.editLayout')}
                    onPress={() => { hapticAction(); close(); input.onEditSpans?.() }}
                  />
                </>
              ) : null}
            </>
          ) : null}
        </>
      ),
    },
    {
      key: 'overlay',
      group: 'view',
      icon: Layers,
      tip: t('v2.gridBar.overlayMenu'),
      active: highlightBorderEnabled(input.highlightSettings),
      panelScroll: true,
      panel: () => (
        <GridMenuPanel
          overlay={input.overlay}
          onChangeOverlay={input.onChangeOverlay}
          deviceInfo={input.deviceInfo}
          onChangeDeviceInfo={input.onChangeDeviceInfo}
          highlight={input.highlightSettings}
          onSetHighlight={input.onSetHighlightSettings}
        />
      ),
    },
    {
      key: 'activeOnly',
      group: 'view',
      icon: Filter,
      tip: t('v2.gridBar.activeOnly'),
      active: input.activeOnly,
      onPress: () => { hapticTap(); input.onToggleActiveOnly() },
    },
    ...(input.onToggleTimeline
      ? [
          {
            key: 'timeline',
            group: 'view',
            icon: Clock,
            tip: t('v2.gridBar.timeline'),
            active: input.timelineOn === true,
            onPress: () => { hapticTap(); input.onToggleTimeline?.() },
          } satisfies ControlBarAction,
        ]
      : []),
    ...(input.fullscreen
      ? [
          {
            key: 'fullscreen',
            group: 'manage',
            icon: input.fullscreen.on ? Minimize2 : Maximize2,
            tip: input.fullscreen.on ? t('v2.gridBar.exitFullscreen') : t('v2.gridBar.fullscreen'),
            onPress: () => { hapticTap(); input.fullscreen?.onToggle() },
          } satisfies ControlBarAction,
        ]
      : []),
    ...(input.onSelectToolbarPosition && input.toolbarPosition
      ? [
          {
            key: 'position',
            group: 'manage',
            icon: PanelLeft,
            tip: t('v2.gridBar.position'),
            panel: (close: () => void) => (
              <>
                {TOOLBAR_POSITIONS.map((p) => (
                  <ControlBarOption
                    key={p}
                    label={t(POSITION_LABEL[p])}
                    selected={p === input.toolbarPosition}
                    onPress={() => { hapticTap(); input.onSelectToolbarPosition?.(p); close() }}
                  />
                ))}
              </>
            ),
          } satisfies ControlBarAction,
        ]
      : []),
    ...(input.onShare
      ? [{ key: 'share', group: 'manage', icon: Share2, tip: t('v2.gridBar.share'), onPress: input.onShare } satisfies ControlBarAction]
      : []),
    ...(input.onSaveAs
      ? [{ key: 'saveAs', group: 'manage', icon: Plus, tip: t('v2.gridBar.saveAs'), onPress: input.onSaveAs } satisfies ControlBarAction]
      : []),
    ...(input.onEdit
      ? [{ key: 'edit', group: 'manage', icon: Pencil, tip: t('v2.gridBar.edit'), onPress: input.onEdit } satisfies ControlBarAction]
      : []),
  ]
}
