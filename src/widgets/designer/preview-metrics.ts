/**
 * The measures of the native widget renderer, for the designer's preview: the size scale (`WidgetScaleMetrics.swift`), the
 * round face's shares (`GaugeFace`) and the levels of ink a one-hue face keeps (`DrawInk.level`). `preview-metrics.spec.ts`
 * compares every number with the Swift source.
 */
export const TEXT_SIZE = { xxs: 8, xs: 10, s: 12, m: 14, l: 18, xl: 22, xxl: 28 } as const
export const ICON_SIZE = { xxs: 10, xs: 14, s: 18, m: 22, l: 26, xl: 40, xxl: 56 } as const
export const SPACE_SIZE = { none: 0, xs: 2, s: 4, m: 8, l: 12, xl: 16 } as const

export type PreviewSize = keyof typeof TEXT_SIZE
export type PreviewSpace = keyof typeof SPACE_SIZE

/** A ring that fills a round face, as shares of the face's side. */
export const GAUGE_FACE = { line: 0.09, number: 0.38, label: 0.17, labels: 0.62 } as const

export const BAR_HEIGHT = 6

/** What is left of an ink when the system paints the whole widget in one hue. */
export const INK_LEVEL = { foreground: 1, muted: 0.62, track: 0.28 } as const

/** The bands of a zones gauge in one hue, dimmest first. */
export function zoneLevel(index: number, count: number): number {
  return count > 1 ? 0.35 + (0.55 * index) / (count - 1) : 1
}
