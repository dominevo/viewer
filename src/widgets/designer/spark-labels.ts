/**
 * Where the numbers of a chart's lowest and highest point are written (planning#1628), by the rule of
 * `Core/WidgetSparkLabels.swift`: beside their dots, inside the frame, never on an end of the line, on the other dot or on
 * the other number. Both sides run the cases of `Tests/Fixtures/spark-labels.json`. Pure.
 */
export interface SparkPoint {
  readonly x: number
  readonly y: number
}

export interface SparkFrame {
  readonly line: readonly SparkPoint[]
  readonly width: number
  readonly height: number
  /** The places of the two extremes on the line. */
  readonly low: number
  readonly high: number
  readonly lowWidth: number
  readonly highWidth: number
  /** The height of a number. */
  readonly text: number
}

/** The radius of a dot, and the space between it and its number. */
export const SPARK_DOT = 3
const GAP = 2
/** How far up or down a number may slide beside its dot to keep off the line, in shares of its height. */
const SLIDES = [0, -0.35, 0.35, -0.7, 0.7] as const

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

const boxAt = ({ x, y }: SparkPoint, width: number, height: number): Box => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 })
const near = (box: Box, point: SparkPoint, reach: number): boolean =>
  point.x > box.left - reach && point.x < box.right + reach && point.y > box.top - reach && point.y < box.bottom + reach
const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** How much of the line runs under the box, in points, read at eight places of each stretch. */
function covered(line: readonly SparkPoint[], box: Box): number {
  return line.slice(1).reduce((sum, b, index) => {
    const a = line[index] ?? b
    const inside = Array.from({ length: 8 }, (_, step) => (step + 0.5) / 8).filter((t) => near(box, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, 0))
    return sum + (Math.hypot(b.x - a.x, b.y - a.y) * inside.length) / 8
  }, 0)
}

function placeOf(frame: SparkFrame, at: number, other: number, own: number, sides: readonly number[], taken: Box | null): SparkPoint | null {
  const { line, width, height, text } = frame
  const dot = line[at]
  const far = line[other]
  if (dot === undefined || far === undefined) return null
  const ends = [line[0], line.at(-1)].filter((end): end is SparkPoint => end !== undefined && (end.x !== dot.x || end.y !== dot.y))
  let best: { readonly place: SparkPoint; readonly cost: number } | null = null
  for (const side of sides) {
    for (const slide of SLIDES) {
      const place = { x: dot.x + side * (SPARK_DOT + GAP + own / 2), y: Math.min(Math.max(dot.y + slide * text, text / 2), height - text / 2) }
      const box = boxAt(place, own, text)
      if (box.left < 0 || box.right > width || box.top < 0 || box.bottom > height || near(box, far, SPARK_DOT)) continue
      if (ends.some((end) => near(box, end, 1)) || (taken !== null && meets(box, taken))) continue
      const cost = covered(line, box)
      if (cost < (best?.cost ?? Infinity) - 0.01) best = { place, cost }
    }
  }
  return best?.place ?? null
}

/** The places of the two numbers, by their centres; `null` for one with no room, which is then not written. */
export function sparkLabels(frame: SparkFrame): { readonly low: SparkPoint | null; readonly high: SparkPoint | null } {
  // The lowest looks after itself first on its right, the highest on its left, where the line has not climbed yet.
  const low = placeOf(frame, frame.low, frame.high, frame.lowWidth, [1, -1], null)
  const high = placeOf(frame, frame.high, frame.low, frame.highWidth, [-1, 1], low === null ? null : boxAt(low, frame.lowWidth, frame.text))
  return { low, high }
}
