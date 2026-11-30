/**
 * GridDeviceInfo — the device-information pill for a WHOLE grid wall. Every
 * platform draws the wall in ONE embed (`GridLiveEmbed` in a WebView, `.web`
 * in an iframe); this reads the global setting itself so both hosts mount one
 * identical element and cannot disagree.
 */
import React from 'react'
import { DeviceInfoOverlay } from '../camera/DeviceInfoOverlay.js'
import { OverlayStack } from '../camera/overlay/OverlayStack.js'
import { OverlayFrame } from '../camera/overlay/OverlayFrame.js'
import type { OverlayPosition } from '../camera/overlay/overlay-position.js'

/** A wall is far wider than any one picture is read at; the pill grows with the
 *  overlay size but not past this multiplier. */
const WALL_MAX_SCALE = 1.4

/** `position` is the GRID's own setting (one pill per wall, anchored to the
 *  whole wall — it describes the viewing device, not any camera). */
export function GridDeviceInfo({ position }: { readonly position: OverlayPosition }): React.JSX.Element | null {
  if (position === 'off') return null
  return (
    <OverlayFrame fit="cover" maxScale={WALL_MAX_SCALE}>
      <OverlayStack
        userOrder={[]}
        entries={[{ id: 'deviceInfo', anchor: position, node: <DeviceInfoOverlay /> }]}
      />
    </OverlayFrame>
  )
}
