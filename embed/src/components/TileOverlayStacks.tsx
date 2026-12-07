/**
 * TileOverlayStacks — THE overlay component of the embed: every placed
 * indicator of one camera, stacked per anchor by the app's own pure stacking
 * (`embed/tile-stack` -> `overlay-stack`). Mounted by `GridTilePlayer` (a wall
 * tile) and `EmbedPlayerPage` (the single view), so one config gives the same
 * stacks in both. The message contract (config, reserved slots, playback
 * values) is `embed/overlay-contract`.
 *
 * Live values come from the hub feed each indicator opens itself; while
 * `playback` is present (recorded playback) the motion pill, the audio meter
 * and the occupancy chips draw the shared playback source's frame at the
 * embed's own playhead instead (`playback/use-overlay-playback`).
 */
import { Fragment, useMemo, type CSSProperties, type ReactElement, type RefObject } from 'react'
import type { System } from '@dominevo/sdk'
import type { TileOverlayConfig } from '../embed/embed-grid-config'
import type { ReservedSlots } from '../embed/overlay-contract'
import type { DeviceInfo } from '../embed/device-info'
import { isGatedOut, NO_INSETS, type Insets } from '../embed/overlay-view'
import { DEFAULT_TILE_LABELS, resolveTileLabels, type TileLabels } from '../embed/tile-labels'
import { scaleVarStyle } from '../embed/overlay-size'
import { stepScale } from '../../../src/components/camera/overlay/overlay-size'
import type { PlaybackOverlayFrame } from '../../../src/playback-overlay/playback-overlay-source'
import { buildTileStacks, type TileIndicatorId } from '../embed/tile-stack'
import { useVirtualOsd } from '../embed/use-virtual-osd'
import { virtualItemId, type VirtualOsdLine } from '../embed/virtual-osd'
import type { OverlayAnchor } from '../embed/tile-overlays'
import {
  TileCameraName,
  TileDeviceInfo,
  TileDoorbell,
  TileVirtualLine,
  hasDoorbellFeature,
  useDeviceIdentity,
} from './TileIdentityIndicators'
import {
  TileAudioMeter,
  TileMotionBadge,
  TileOccupancy,
  TileStackContext,
  TileStats,
  TileViewers,
} from './TileIndicators'

const NO_VIRTUAL_LINES: readonly VirtualOsdLine[] = []

export interface TileOverlayStacksProps {
  readonly system: System
  readonly deviceId: number
  readonly overlay: TileOverlayConfig | undefined
  /** Space the client's native chrome occupies, per anchor. */
  readonly reserved?: ReservedSlots
  /** Recorded playback: the shared source's frame at the playhead. Absent = live. */
  readonly playback?: PlaybackOverlayFrame
  /** The auto-hiding controls are showing — what `overlay.fade` follows. A
   *  client without auto-hiding controls leaves it `true`: nothing fades. */
  readonly controlsVisible?: boolean
  /** The client's safe-area padding, added to the stack gutter. */
  readonly insets?: Insets
  /** The LIVE stream is held (paused): the live indicators step aside. */
  readonly livePaused?: boolean
  /** The frame's own scale (`--ov`), the base a stepped indicator scales from. */
  readonly scale?: number
  /** The words, when the page owns them (a wall); else the config's own. */
  readonly labels?: TileLabels
  /** A tap on the audio meter: the client opens its own placement picker. */
  readonly onPressAudioMeter?: () => void
  /** The viewing device's facts, for the `deviceInfo` row (single view only). */
  readonly deviceInfo?: DeviceInfo
  /** The element the stream stats are measured on. */
  readonly containerRef: RefObject<HTMLDivElement | null>
}

export function TileOverlayStacks({
  system,
  deviceId,
  overlay,
  reserved,
  playback,
  controlsVisible = true,
  insets = NO_INSETS,
  livePaused = false,
  scale = 1,
  labels: pageLabels,
  onPressAudioMeter,
  deviceInfo,
  containerRef,
}: TileOverlayStacksProps) {
  const labels = useMemo(
    () => (pageLabels !== undefined && pageLabels !== DEFAULT_TILE_LABELS ? pageLabels : resolveTileLabels(overlay?.labels)),
    [pageLabels, overlay?.labels],
  )
  // The camera's identity (name, state, features) is read once for every row
  // that needs it; a tile that places neither asks nothing.
  const needsIdentity = overlay?.cameraName !== undefined || overlay?.doorbell !== undefined
  const identity = useDeviceIdentity(system, deviceId, needsIdentity)
  const hasDoorbell = hasDoorbellFeature(identity)
  // The hub's own lines need no overlay config: a camera with only virtual
  // layers still draws them.
  // Hub lines are not controls: the hub burns the same text into the stream, so
  // they stay visible when the controls fade (unlike the old readouts).
  // `null` = not answered yet; nothing is drawn until the hub says what it has.
  const virtualLines = useVirtualOsd(system, deviceId) ?? NO_VIRTUAL_LINES
  const stacks = useMemo(() => {
    const view = {
      controlsVisible,
      insets,
      // The doorbell row exists only for a camera that HAS a button, and is not
      // drawn (nor given room) until the hub has answered which it is.
      gatedOut: (id: string): boolean => (id === 'doorbell' && hasDoorbell !== true) || isGatedOut(id, { livePaused, playback }),
    }
    return buildTileStacks(overlay, reserved, { ...view, virtualLines })
  }, [overlay, reserved, controlsVisible, insets, livePaused, playback, hasDoorbell, virtualLines])
  const stepped = (id: string, node: ReactElement): ReactElement => {
    const step = overlay?.sizeSteps?.[id] ?? 0
    // Keyed by indicator id in both branches: a row that leaves its stack (a
    // faded name) must not shift the others' positions and remount them.
    if (step === 0) return <Fragment key={id}>{node}</Fragment>
    const style: CSSProperties = { display: 'contents', ...scaleVarStyle(stepScale(scale, step)) }
    return (
      <div key={id} style={style}>
        {node}
      </div>
    )
  }
  const draw = (id: TileIndicatorId, anchor: OverlayAnchor): ReactElement | null => {
    if (id.startsWith('virtual:')) {
      const line = virtualLines.find((l) => virtualItemId(l) === id)
      return line === undefined ? null : <TileVirtualLine line={line} />
    }
    switch (id) {
      case 'cameraName':
        return (
          <TileCameraName
            deviceId={deviceId}
            identity={identity}
            text={overlay?.cameraNameText}
            fallbackPrefix={labels.camera}
          />
        )
      case 'doorbell':
        return <TileDoorbell system={system} deviceId={deviceId} labels={labels} />
      case 'deviceInfo':
        return <TileDeviceInfo info={deviceInfo} labels={labels} />
      case 'motionBadge':
        return (
          <TileMotionBadge
            deviceId={deviceId}
            anchor={anchor}
            playbackMotion={playback ? playback.availability === 'known' && playback.motion : undefined}
          />
        )
      case 'audioMeter':
        return (
          <TileAudioMeter
            deviceId={deviceId}
            anchor={anchor}
            playbackDbfs={playback ? (playback.availability === 'known' ? playback.audioDbfs : null) : undefined}
            onPress={onPressAudioMeter}
          />
        )
      case 'occupancy':
        return (
          <TileOccupancy
            system={system}
            deviceId={deviceId}
            anchor={anchor}
            playbackCounts={playback ? (playback.availability === 'known' ? playback.occupancy : []) : undefined}
          />
        )
      case 'stats':
        return <TileStats containerRef={containerRef} anchor={anchor} />
      case 'viewers':
        return <TileViewers system={system} deviceId={deviceId} anchor={anchor} />
      default:
        return null
    }
  }
  return (
    <>
      {stacks.map((stack) => (
        <div key={stack.anchor} style={stack.style} data-testid={`tile-stack-${stack.anchor}`}>
          <TileStackContext.Provider value>
            {stack.ids.map((id) => {
              const node = draw(id, stack.anchor)
              return node === null ? null : stepped(id, node)
            })}
          </TileStackContext.Provider>
        </div>
      ))}
    </>
  )
}
