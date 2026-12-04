/**
 * frame-top — what the shell frame spends at the top of the camera detail.
 *
 * The detail wears the frame's title-less top bar (planning#915 S8), which spends the top
 * safe-area inset and its own height above the column; the screen pads and sizes below it.
 * Fill mode is immersive: the frame draws nothing, the picture owns the window. Until the
 * frame has claimed the bar the screen spends the inset itself.
 *
 * Pure — no React. The bar's height is `navigation/bar-kind.ts`'s.
 */
import { homeBarHeight, homeBarVariant } from '../../navigation/bar-kind.js'

export interface DetailFrameTopInput {
  /** The picture owns the whole window (explicit fullscreen, a phone in landscape). */
  readonly fill: boolean
  /** The frame is drawing its top bar (`TopInsetSpentContext`). */
  readonly barDrawn: boolean
  /** `useSafeAreaInsets().top`. */
  readonly insetTop: number
  /** The shell rail is beside the column (the bar is its wide, 56 pt form). */
  readonly railShown: boolean
}

/** The vertical space above the camera-detail column that is not the column's. */
export function detailFrameTop({ fill, barDrawn, insetTop, railShown }: DetailFrameTopInput): number {
  if (fill) return 0
  if (!barDrawn) return insetTop
  return insetTop + homeBarHeight(homeBarVariant({ railShown }))
}
