/**
 * The picture's box height as a pure function of the live scale and a plain
 * parameter record.
 *
 * The screen used to build this rule as a `useCallback` closed over six
 * values, so any of them changing (the safe-area frame jittering `maxHeight`,
 * a settings flip) minted a new `heightFor`, which rebuilt the pinch and the
 * whole gesture tree in the middle of a pinch. Now the record lives in ONE
 * shared value and the rule is a function of it: the callback is stable for the
 * life of the screen and a parameter change is just a new value.
 */
import { growBoxHeight } from '../../live/zoom-render.js'

export interface ZoomBoxParams {
  readonly fill: boolean
  readonly winHeight: number
  readonly isWideDetail: boolean
  readonly wideStreamH: number
  readonly pinchExpandsHeight: boolean
  readonly defaultHeight: number
  readonly maxHeight: number
  readonly growScale: number
}

/** The height the layout itself asks for, which React states on the box. */
export function zoomBoxRestHeight(p: ZoomBoxParams): number {
  'worklet'
  if (p.fill) return p.winHeight
  if (p.isWideDetail) return p.wideStreamH
  return p.defaultHeight
}

/** The height the box has at this scale: the rest height, or more under a pinch. */
export function zoomBoxHeight(scale: number, p: ZoomBoxParams): number {
  'worklet'
  const rest = zoomBoxRestHeight(p)
  if (p.fill || p.isWideDetail || !p.pinchExpandsHeight) return rest
  return Math.max(
    rest,
    growBoxHeight(scale, { rest, max: p.maxHeight, growScale: p.growScale }),
  )
}

/**
 * What the animated style sets on the box: `minHeight`, never `height`.
 *
 * Reanimated writes over React's props and can do it late, or keep the last
 * value of a property. A `height` written in portrait then stayed on the
 * landscape box (planning#1787). A `minHeight` of 0 asks for nothing, so React's
 * `height` decides the box in every layout and the pinch can only lift it.
 */
export function zoomBoxMinHeight(scale: number, p: ZoomBoxParams): number {
  'worklet'
  const height = zoomBoxHeight(scale, p)
  return height > zoomBoxRestHeight(p) ? height : 0
}
