/**
 * Sparkline geometry, pure. A `null` sample is a GAP: the line is cut there, never drawn
 * through it and never dropped to zero. A run of one sample becomes a dot (a line needs two).
 */
export type SparkSample = number | null | undefined

export interface SparkPoint {
  readonly x: number
  readonly y: number
}

export interface SparkGeometry {
  /** One `M x y L x y …` path per run of consecutive samples (two or more). */
  readonly paths: readonly string[]
  /** Samples that stand alone between gaps. */
  readonly dots: readonly SparkPoint[]
  /** The last sample, when there is one: the "now" marker. */
  readonly last: SparkPoint | null
}

const EMPTY: SparkGeometry = { paths: [], dots: [], last: null }

const isValue = (s: SparkSample): s is number => typeof s === 'number' && Number.isFinite(s)

const fix = (n: number): string => String(Math.round(n * 100) / 100)

export function sparkGeometry(samples: readonly SparkSample[], width: number, height: number, pad: number): SparkGeometry {
  const values = samples.filter(isValue)
  if (values.length === 0 || width <= 0 || height <= 0) return EMPTY
  const min = Math.min(...values)
  const max = Math.max(...values)
  const innerW = Math.max(0, width - pad * 2)
  const innerH = Math.max(0, height - pad * 2)
  const stepX = samples.length > 1 ? innerW / (samples.length - 1) : 0
  // A flat series sits on the middle line: neither "empty" nor "at the top".
  const yOf = (v: number): number => (max === min ? height / 2 : pad + innerH - ((v - min) / (max - min)) * innerH)
  const xOf = (i: number): number => (samples.length > 1 ? pad + i * stepX : width / 2)

  const runs: SparkPoint[][] = []
  let current: SparkPoint[] = []
  let last: SparkPoint | null = null
  samples.forEach((s, i) => {
    if (!isValue(s)) {
      if (current.length > 0) runs.push(current)
      current = []
      return
    }
    const p = { x: xOf(i), y: yOf(s) }
    current.push(p)
    last = p
  })
  if (current.length > 0) runs.push(current)

  const paths = runs.filter((r) => r.length > 1).map((r) => r.map((p, i) => `${i === 0 ? 'M' : 'L'}${fix(p.x)} ${fix(p.y)}`).join(' '))
  const dots = runs.filter((r) => r.length === 1).flatMap((r) => r)
  return { paths, dots, last }
}
