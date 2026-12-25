/** Points in time as SVG paths. Two periods laid over each other share one scale. */
import type { LinePoint } from './chart-data.js'
import type { TimeWindow } from './chart-window.js'

export interface Box {
  readonly width: number
  readonly height: number
  /** Kept free at every edge, for the stroke. */
  readonly pad: number
}

export interface Scale {
  readonly min: number
  readonly max: number
}

export function scaleOf(...lines: readonly (readonly LinePoint[])[]): Scale | null {
  const values = lines.flatMap((points) => points.flatMap((p) => (p.v === null ? [] : [p.v])))
  if (values.length === 0) return null
  return values.reduce<Scale>((s, v) => ({ min: Math.min(s.min, v), max: Math.max(s.max, v) }), { min: values[0] ?? 0, max: values[0] ?? 0 })
}

const fix = (n: number): string => String(Math.round(n * 10) / 10)

/** One path per unbroken run; a value alone between two holes is a short dash. */
export function linePaths(points: readonly LinePoint[], { from, to }: TimeWindow, { min, max }: Scale, { width, height, pad }: Box): readonly string[] {
  if (width <= pad * 2 || to <= from) return []
  const x = (t: number): number => pad + ((t - from) / (to - from)) * (width - pad * 2)
  // A flat line sits in the middle: neither at the bottom nor at the top.
  const y = (v: number): number => (max === min ? height / 2 : height - pad - ((v - min) / (max - min)) * (height - pad * 2))
  const paths: string[] = []
  let run: string[] = []
  const close = (): void => {
    const [first] = run
    if (first !== undefined) paths.push(run.length === 1 ? `M${first}h1` : `M${run.join('L')}`)
    run = []
  }
  for (const p of points) {
    if (p.v === null) close()
    else run.push(`${fix(x(p.t))} ${fix(y(p.v))}`)
  }
  close()
  return paths
}
