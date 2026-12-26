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
export const GAUGE_FACE = { line: 0.09, number: 0.38, label: 0.17, labels: 0.52, labelCenter: 0.85, gap: 0.05, wideGap: 0.16, rowNumber: 0.44, rowLabel: 0.19, rowWidth: 0.56, rowOffset: 0.32, valueRise: 0.07, unitDrop: 0.25, arrow: 1.2, chartWidth: 0.56, chartHeight: 0.18, chartDrop: 0.28, chartLine: 0.035, icon: 0.22, iconRise: 0.2, iconNumber: 0.32, iconDrop: 0.11 } as const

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
}

/** The ends a face `side` wide writes (`GaugeFace.ends`): as they are, else without their decimals, else none. */
export function faceEnds(ends: GaugeEnds, side: number): { readonly low: string; readonly high: string; readonly points: number } | null {
  for (const pair of [{ low: ends.low ?? '', high: ends.high ?? '' }, ends.whole]) {
    if (pair === null || (pair.low === '' && pair.high === '')) continue
    const points = ringLabelPoints(pair.low, pair.high, side)
    if (points !== null) return { ...pair, points }
  }
  return null
}

/** The space on each side of a marker set apart on a coloured arc, in widths of its line (`GaugeFace.markerGap`). */
export const MARKER_GAP = 0.45

/** A drawn stretch of a wholly coloured arc: `from`...`to` of the sweep (0...1), in the colour of its band. */
export interface ArcStretch {
  readonly band: number
  readonly from: number
  readonly to: number
}

/** The bands of a coloured arc with the room of its marker left out (`GaugeFace.stretches`); `reach` is half of that room. */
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

/** The ends at the two extremities of the corner's gauge (`GaugeFace.cornerEnds`), by the same rule. */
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
export const INK_LEVEL = { foreground: 1, muted: 0.62, track: 0.28 } as const

/** The bands of a zones gauge in one hue, dimmest first. */
export function zoneLevel(index: number, count: number): number {
  return count > 1 ? 0.35 + (0.55 * index) / (count - 1) : 1
}
