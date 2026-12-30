/** Where a player of a frame's own shape sits to cover a box (planning#1696). Pure. */
export interface PictureSize {
  readonly width: number
  readonly height: number
}

export interface PictureBox extends PictureSize {
  readonly left: number
  readonly top: number
}

/** `null` when either has no size. */
export function coverBox(box: PictureSize, frame: PictureSize): PictureBox | null {
  if (box.width <= 0 || box.height <= 0 || frame.width <= 0 || frame.height <= 0) return null
  const scale = Math.max(box.width / frame.width, box.height / frame.height)
  const width = frame.width * scale
  const height = frame.height * scale
  return { width, height, left: (box.width - width) / 2, top: (box.height - height) / 2 }
}
