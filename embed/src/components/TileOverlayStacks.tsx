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
import { useMemo, type RefObject } from 'react'
import type { System } from '@dominevo/sdk'
import type { TileOverlayConfig } from '../embed/embed-grid-config'
import type { ReservedSlots } from '../embed/overlay-contract'
import type { DeviceInfo } from '../embed/device-info'
import type { PlaybackOverlayFrame } from '../../../src/playback-overlay/playback-overlay-source'
import { buildTileStacks } from '../embed/tile-stack'
import {
  TileCameraName,
  TileDeviceInfo,
  TileDoorbell,
  TileReadout,
} from './TileIdentityIndicators'
import {
  TileAudioMeter,
  TileMotionBadge,
  TileOccupancy,
  TileStackContext,
  TileStats,
  TileViewers,
} from './TileIndicators'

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
  deviceInfo,
  containerRef,
}: TileOverlayStacksProps) {
  const stacks = useMemo(
    () => buildTileStacks(overlay, reserved, controlsVisible),
    [overlay, reserved, controlsVisible],
  )
  return (
    <>
      {stacks.map((stack) => (
        <div key={stack.anchor} style={stack.style} data-testid={`tile-stack-${stack.anchor}`}>
          <TileStackContext.Provider value>
            {stack.ids.map((id) => {
              if (id.startsWith('readout:')) {
                const readout = overlay?.readouts?.find((r) => `readout:${r.id}` === id)
                return readout === undefined ? null : (
                  <TileReadout key={id} system={system} deviceId={deviceId} readout={readout} />
                )
              }
              switch (id) {
                case 'cameraName':
                  return <TileCameraName key={id} system={system} deviceId={deviceId} />
                case 'doorbell':
                  return <TileDoorbell key={id} system={system} deviceId={deviceId} />
                case 'deviceInfo':
                  return <TileDeviceInfo key={id} info={deviceInfo} />
                case 'motionBadge':
                  return (
                    <TileMotionBadge
                      key={id}
                      deviceId={deviceId}
                      anchor={stack.anchor}
                      playbackMotion={playback ? playback.availability === 'known' && playback.motion : undefined}
                    />
                  )
                case 'audioMeter':
                  return (
                    <TileAudioMeter
                      key={id}
                      deviceId={deviceId}
                      anchor={stack.anchor}
                      playbackDbfs={playback ? (playback.availability === 'known' ? playback.audioDbfs : null) : undefined}
                    />
                  )
                case 'occupancy':
                  return (
                    <TileOccupancy
                      key={id}
                      system={system}
                      deviceId={deviceId}
                      anchor={stack.anchor}
                      playbackCounts={playback ? (playback.availability === 'known' ? playback.occupancy : []) : undefined}
                    />
                  )
                case 'stats':
                  return <TileStats key={id} containerRef={containerRef} anchor={stack.anchor} />
                case 'viewers':
                  return <TileViewers key={id} system={system} deviceId={deviceId} anchor={stack.anchor} />
              }
            })}
          </TileStackContext.Provider>
        </div>
      ))}
    </>
  )
}
