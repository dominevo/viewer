/** The height of a media viewer's stage: 16:9, and with `fit` never so tall that the details leave the window. */

/** The approved desktop drawing: 620 px of a 900 px window (planning#1577). */
const FIT_WINDOW_SHARE = 0.69

export interface MediaStageBox {
  readonly stageWidth: number
  readonly windowHeight: number
  readonly fit: boolean
}

export function mediaStageHeight({ stageWidth, windowHeight, fit }: MediaStageBox): number {
  const wide = (stageWidth * 9) / 16
  return Math.round(fit ? Math.min(wide, windowHeight * FIT_WINDOW_SHARE) : wide)
}
