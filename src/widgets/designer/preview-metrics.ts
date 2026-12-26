/**
 * The measures of the native widget renderer, for the designer's preview: the size scale (`WidgetScaleMetrics.swift`), the
 * round face's shares (`GaugeFace`) and the levels of ink a one-hue face keeps (`DrawInk.level`). `preview-metrics.spec.ts`
 * compares every number with the Swift source.
 */
export const TEXT_SIZE = { xxs: 8, xs: 10, s: 12, m: 14, l: 18, xl: 22, xxl: 28, display: 34 } as const
export const ICON_SIZE = { xxs: 10, xs: 14, s: 18, m: 22, l: 26, xl: 40, xxl: 56, display: 72 } as const
export const SPACE_SIZE = { none: 0, xs: 2, s: 4, m: 8, l: 12, xl: 16 } as const

export type PreviewSize = keyof typeof TEXT_SIZE
export type PreviewSpace = keyof typeof SPACE_SIZE

/** A ring that fills a round face, as shares of the face's side. */
export const GAUGE_FACE = { line: 0.09, number: 0.38, numberRise: 0.04, label: 0.24, labels: 0.69, labelCenter: 0.775, gap: 0.06, wideGap: 0.2, rowNumber: 0.44, rowLabel: 0.19, rowWidth: 0.56, rowOffset: 0.32, valueRise: 0.07, unitDrop: 0.25, arrow: 1.2, chartWidth: 0.56, chartHeight: 0.18, chartDrop: 0.28, chartLine: 0.035, icon: 0.22, iconRise: 0.2, iconNumber: 0.32, iconDrop: 0.11 } as const

/** The width of a label in ems: figures are one width, a point or a sign less. */
export function ems(text: string): number {
  return [...text].reduce((sum, char) => sum + (char === '.' || char === ',' ? 0.32 : char === '-' || char === '\u2212' ? 0.48 : char === '%' ? 0.9 : 0.66), 0)
}

/** An end with no answer keeps the room of the other. */
function pairEms(low: string, high: string): number {
  return low === '' || high === '' ? 2 * Math.max(ems(low), ems(high)) : ems(low) + ems(high)
}

/** The most an arc beside its value takes of a rectangular face (`GaugeFace.ringBeside`). */
export const RING_BESIDE = 52

/** The smallest label, in points, that can be read on a face (`GaugeFace.legible`). */
export const LEGIBLE_POINTS = 6

/** The same for an arc beside its value, where smaller ends are a text of their own (`GaugeFace.legibleBeside`). */
export const LEGIBLE_BESIDE_POINTS = 8

/** An end this large keeps its decimals (`GaugeFace.comfortable`). */
export const COMFORTABLE_POINTS = 10

/** How much larger, in points, whole ends must be drawn to take the place of exact ones (`GaugeFace.wholeGain`). */
export const WHOLE_GAIN = 1

/** The most rounding may move an end that can be read as it is, as a share of the range (`GaugeFace.wholeShift`). */
export const WHOLE_SHIFT = 0.1

/** The swept angle of the open arc that is a whole round face, in degrees (`GaugeFace.sweep`). */
export const FACE_SWEEP = 235

/** The size of the ends in points on a face `side` wide, or `null` when it could not be read (`GaugeFace.ringLabelPoints`). */
export function ringLabelPoints(low: string, high: string, side: number): number | null {
  const points = side * ringLabelShare(low, high)
  return points >= LEGIBLE_POINTS ? points : null
}

/** The ends of a gauge as text, with the shorter pair for a small face. */
export interface GaugeEnds {
  readonly low: string | null
  readonly high: string | null
  readonly whole: { readonly low: string; readonly high: string } | null
  readonly isWholeClose: boolean
}

/** The ends of a gauge as a face writes them, and their one size in points (`DrawFaceEnds`). */
export interface FaceEnds {
  readonly low: string
  readonly high: string
  readonly points: number
}

/**
 * The ends a face `side` wide writes (`GaugeFace.ends`): without their decimals when that makes small ones clearly larger and
 * keeps them close to the range, or when the exact ones cannot be read; none when they come out under `smallest`.
 */
export function faceEnds(ends: GaugeEnds, side: number, smallest: number = LEGIBLE_POINTS): FaceEnds | null {
  const written = (low: string, high: string): FaceEnds | null => {
    const points = low === '' && high === '' ? null : ringLabelPoints(low, high, side)
    return points === null ? null : { low, high, points }
  }
  const exact = written(ends.low ?? '', ends.high ?? '')
  const whole = ends.whole === null ? null : written(ends.whole.low, ends.whole.high)
  const isRounded = whole !== null && (exact === null || (ends.isWholeClose && exact.points < COMFORTABLE_POINTS && whole.points >= exact.points + WHOLE_GAIN))
  const chosen = isRounded ? whole : exact
  return chosen !== null && chosen.points >= smallest ? chosen : null
}

/** The space on each side of a marker set apart on an arc, coloured all along or filled up to it, in widths of its line (`GaugeFace.markerGap`). */
export const MARKER_GAP = 0.45

/** A drawn stretch of an arc that is cut open around its marker: `from`...`to` of the sweep (0...1), in the colour of its band. */
export interface ArcStretch {
  readonly band: number
  readonly from: number
  readonly to: number
}

/** The bands of an arc with the room of its marker left out (`GaugeFace.stretches`); `reach` is half of that room. */
export function arcStretches(bands: readonly { readonly from: number; readonly to: number }[], marker: number | null, reach: number): readonly ArcStretch[] {
  return bands.flatMap((band, index) => {
    if (marker === null) return [{ band: index, from: band.from, to: band.to }]
    return [
      { band: index, from: band.from, to: Math.min(band.to, marker - reach) },
      { band: index, from: Math.max(band.from, marker + reach), to: band.to },
    ].filter((stretch) => stretch.to - stretch.from > 0.0001)
  })
}

/** The size of a trend's arrow and change under a value, as a share of the face (`GaugeFace.trendLabel`). */
export function trendLabelShare(change: string): number {
  return Math.min(GAUGE_FACE.rowLabel, GAUGE_FACE.rowWidth / (GAUGE_FACE.arrow + ems(change)))
}

/** The most an end of the corner's curved gauge may take, in ems (`GaugeFace.cornerEnd`). */
export const CORNER_END = 2.7

/** The ends at the two extremities of the corner's gauge (`GaugeFace.cornerEnds`): as they are where they fit, else whole, else none. */
export function cornerEnds(ends: GaugeEnds): { readonly low: string; readonly high: string } | null {
  for (const pair of [{ low: ends.low ?? '', high: ends.high ?? '' }, ends.whole]) {
    if (pair !== null && (pair.low !== '' || pair.high !== '') && Math.max(ems(pair.low), ems(pair.high)) <= CORNER_END) return pair
  }
  return null
}

/** The size a text is drawn at to stay on one line `width` wide: the native side shrinks it to fit. */
export function fittedPoints(text: string, points: number, width: number): number {
  return text === '' ? points : Math.min(points, width / ems(text))
}

/** The space between the two ends of a ring (`GaugeFace.ringGap`). */
export function ringGapShare(low: string, high: string): number {
  return Math.min(GAUGE_FACE.wideGap, GAUGE_FACE.labels - pairEms(low, high) * ringLabelShare(low, high))
}

/** The ONE size of the two ends of a ring (`GaugeFace.ringLabel`), as a share of the face. */
export function ringLabelShare(low: string, high: string): number {
  const width = pairEms(low, high)
  return width > 0 ? Math.min(GAUGE_FACE.label, (GAUGE_FACE.labels - GAUGE_FACE.gap) / width) : GAUGE_FACE.label
}

/** The ONE size of the two outer rows of a round face (`GaugeFace.rowLabels`). */
export function rowLabelShare(low: string, high: string): number {
  const width = Math.max(ems(low), ems(high))
  return width > 0 ? Math.min(GAUGE_FACE.rowLabel, GAUGE_FACE.rowWidth / width) : GAUGE_FACE.rowLabel
}

/** What the Home Screen insets a design by: the system's content margin and the widget's own. */
export const HOME_MARGIN = 18

export const BAR_HEIGHT = 6

/** What is left of an ink when the system paints the whole widget in one hue. */
export const INK_LEVEL = { foreground: 1, muted: 0.62, track: 0.28, faceTrack: 0.72, faceShade: 0.6 } as const

/** The bands of a zones gauge in one hue, dimmest first. */
export function zoneLevel(index: number, count: number): number {
  return count > 1 ? 0.35 + (0.55 * index) / (count - 1) : 1
}

/** The bands of the arc that is a whole round face, in one hue (`DrawInk.faceZoneLevel`). */
export function faceZoneLevel(index: number, count: number): number {
  return count > 1 ? INK_LEVEL.faceShade + ((1 - INK_LEVEL.faceShade) * index) / (count - 1) : 1
}
