/**
 * tile-sizes — the Custom wall: every camera has a SIZE FACTOR and the wall is
 * packed so each tile's area follows it. Pure — no React, no I/O.
 *
 * THIS FILE EXISTS TWICE, byte for byte: here (`src/grid/tile-sizes.ts`, the
 * editor's preview and the stored-document rules) and in the embed bundle
 * (`embed/src/embed/tile-sizes.ts`, the wall the operator actually watches).
 * The embed is a separate bundle that cannot import `src/`, so the copy is the
 * mechanism, and `src/grid/__tests__/tile-sizes-single-authority.spec.ts` fails
 * the moment the two differ — edit one, copy it over the other. The module has
 * no imports on purpose: that is what keeps it copyable.
 *
 * ## The factor
 *
 * 1× by default. A tile with factor `f` aims at `f²` times the AREA of a 1×
 * tile (`f` is a LINEAR scale: 2× is twice as wide and twice as tall). Snaps are
 * 1×, 1.5×, 2× and 3×; a value between snaps is kept as it is.
 *
 * ## The packer
 *
 * No tile is ever cropped and every tile keeps its own aspect, so a tile's
 * height is the only thing a layout can choose. Two families of candidates:
 *
 *  - ROWS — the #1199 justified rows, weighted. Tiles stay in the caller's
 *    order and each row is scaled so its tiles span the width; a bigger factor
 *    wins a taller row by sharing rows with tiles of its own size.
 *  - BLOCK — the biggest tile as one block on a side and the rest justified in
 *    the strip beside it, the strip's rows stacking to exactly the block's
 *    height. The strip's width and the block's height are solved, not guessed.
 *
 * The winner is the candidate CLOSEST to the requested ratios (the spread of
 * `ln(area / f²)` across tiles — scale-free, so a uniform shrink costs nothing);
 * on a tie it is the one that shows the most tile area, then the one with fewer
 * rows. One guard sits on top: a candidate must show at least
 * {@link MIN_FILL} of the best candidate's area, because exact ratios are always
 * reachable by shrinking every tile into a corner, which is a wall nobody wants.
 */

/** The snaps the editor offers. */
export const SIZE_SNAPS: readonly number[] = [1, 1.5, 2, 3]
export const FACTOR_MIN = 1
export const FACTOR_MAX = 3
/** A phone held upright fits two columns, so a factor never exceeds that there. */
export const PHONE_PORTRAIT_COLUMNS = 2
/** The widest screen still called a phone. */
const PHONE_MAX_WIDTH = 600

/** Sizes by device id (as a string, like every per-device map on the bridge). */
export type TileSizes = Readonly<Record<string, number>>

/** A tile to place: its aspect (w/h) and its size factor. */
export interface SizedTile {
  readonly aspect: number
  readonly factor: number
}

/** One tile's rectangle inside the wall block, in the order the tiles were given. */
export interface SizedTileRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface SizedWall {
  readonly kind: 'rows' | 'block' | 'empty'
  /** The block the page centres. */
  readonly wallW: number
  readonly wallH: number
  readonly tiles: readonly SizedTileRect[]
  /** Spread of `ln(area / f²)` — 0 is exactly the requested ratios. */
  readonly error: number
}

/** A camera's rectangle on the custom wall. */
export interface CustomPlacement extends SizedTileRect {
  readonly deviceId: number
}

export interface CustomWall {
  readonly wallW: number
  readonly wallH: number
  readonly placements: readonly CustomPlacement[]
}

const DEFAULT_ASPECT = 16 / 9
const EPSILON = 1e-9
/** Two errors closer than this are a tie. */
const ERROR_TIE = 0.02
/** A candidate showing less than this share of the best candidate's area is out. */
export const MIN_FILL = 0.5
/** Past this many tiles not every row partition is enumerated (2^(n−1)). */
const MAX_EXHAUSTIVE = 12

const EMPTY_WALL: SizedWall = { kind: 'empty', wallW: 0, wallH: 0, tiles: [], error: 0 }
const NO_RECT: SizedTileRect = { x: 0, y: 0, w: 0, h: 0 }

// ── factors ──────────────────────────────────────────────────────────────────

/** A stored factor made usable: finite, within 1×–3×, two decimals. Anything
 *  else is 1× — a wall missing a tile is worse than one ignoring a number. */
export function normalizeFactor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  return Math.round(Math.min(Math.max(value, FACTOR_MIN), FACTOR_MAX) * 100) / 100
}

/** Is this box a phone held upright? */
export function isPhonePortrait(boxW: number, boxH: number): boolean {
  return boxW > 0 && boxH > boxW && boxW <= PHONE_MAX_WIDTH
}

/**
 * The largest factor a box can hold for `count` cameras: how many 1× tiles of
 * the evenly distributed wall fit across it. A tile wider than the wall is not
 * offered. On an upright phone it is capped at two columns.
 */
export function maxFactorFor(count: number, boxW: number, boxH: number, aspect: number = DEFAULT_ASPECT): number {
  if (count <= 0 || boxW <= 0 || boxH <= 0) return FACTOR_MIN
  let cell = 0
  for (let rows = 1; rows <= count; rows++) {
    const cols = Math.ceil(count / rows)
    if (Math.ceil(count / cols) !== rows) continue
    cell = Math.max(cell, Math.min(boxW / cols, (boxH / rows) * aspect))
  }
  const fit = cell > 0 ? boxW / cell : FACTOR_MIN
  const cap = isPhonePortrait(boxW, boxH) ? PHONE_PORTRAIT_COLUMNS : FACTOR_MAX
  return Math.max(FACTOR_MIN, Math.min(fit, cap, FACTOR_MAX))
}

/** The snaps a factor ceiling still allows. */
export function availableSnaps(maxFactor: number): readonly number[] {
  return SIZE_SNAPS.filter((s) => s <= maxFactor + EPSILON)
}

/**
 * One stepper press: the next snap above (`+1`) or below (`-1`) the current
 * value, which may sit between snaps. At an end it stays put.
 */
export function stepFactor(current: number, direction: 1 | -1, maxFactor: number): number {
  const snaps = availableSnaps(maxFactor)
  const value = normalizeFactor(current)
  if (direction > 0) return snaps.find((s) => s > value + EPSILON) ?? value
  for (let i = snaps.length - 1; i >= 0; i--) {
    const s = snaps[i]
    if (s !== undefined && s < value - EPSILON) return s
  }
  return Math.min(value, FACTOR_MIN)
}

/** The nearest snap the ceiling allows — a drag's release. */
export function snapFactor(value: number, maxFactor: number): number {
  const snaps = availableSnaps(maxFactor)
  const v = normalizeFactor(value)
  let best = snaps[0] ?? FACTOR_MIN
  for (const s of snaps) if (Math.abs(s - v) < Math.abs(best - v)) best = s
  return best
}

/**
 * The factors the wall draws: the stored ones, with an upright phone's two
 * columns applied (a 3× tile becomes a 2× tile, full width). Returns a new
 * list — what is STORED never changes with the screen.
 */
export function effectiveFactors(factors: readonly number[], boxW: number, boxH: number): readonly number[] {
  const cap = isPhonePortrait(boxW, boxH) ? PHONE_PORTRAIT_COLUMNS : FACTOR_MAX
  return factors.map((f) => Math.min(normalizeFactor(f), cap))
}

// ── the packer ───────────────────────────────────────────────────────────────

interface Candidate {
  readonly kind: 'rows' | 'block'
  readonly rowCount: number
  readonly wallW: number
  readonly wallH: number
  readonly tiles: readonly SizedTileRect[]
  readonly area: number
  readonly error: number
}

/** Row lengths of every contiguous split of `n` tiles (balanced ones past the cap). */
function partitions(n: number, factors: readonly number[]): readonly (readonly number[])[] {
  if (n <= 0) return []
  const out: number[][] = []
  if (n <= MAX_EXHAUSTIVE) {
    for (let mask = 0; mask < 1 << (n - 1); mask++) {
      const lens: number[] = []
      let run = 1
      for (let i = 0; i < n - 1; i++) {
        if ((mask >> i) & 1) {
          lens.push(run)
          run = 1
        } else run++
      }
      lens.push(run)
      out.push(lens)
    }
    return out
  }
  for (let rows = 1; rows <= n; rows++) {
    const base = Math.floor(n / rows)
    const extra = n % rows
    out.push(Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0)))
  }
  // A break wherever the factor changes keeps equal-sized tiles together.
  const runs: number[] = []
  let run = 1
  for (let i = 1; i < n; i++) {
    if (factors[i] === factors[i - 1]) run++
    else {
      runs.push(run)
      run = 1
    }
  }
  runs.push(run)
  out.push(runs)
  return out
}

function sumAspects(aspects: readonly number[], from: number, len: number): number {
  let s = 0
  for (let k = 0; k < len; k++) s += aspects[from + k] ?? DEFAULT_ASPECT
  return s
}

/** Spread (population std-dev) of `ln(area / f²)`: 0 = the requested ratios. */
function ratioError(tiles: readonly SizedTileRect[], factors: readonly number[]): number {
  const logs = tiles.map((t, i) => Math.log((t.w * t.h) / Math.max((factors[i] ?? 1) ** 2, EPSILON)))
  const count = Math.max(logs.length, 1)
  const mean = logs.reduce((a, b) => a + b, 0) / count
  const variance = logs.reduce((a, b) => a + (b - mean) ** 2, 0) / count
  return Math.sqrt(variance)
}

function totalArea(tiles: readonly SizedTileRect[]): number {
  return tiles.reduce((a, t) => a + t.w * t.h, 0)
}

/**
 * Weighted justified rows over ALL tiles, in order. A row is as wide as the
 * box; inside it a tile of factor `f` is `f` times as tall as a 1× tile
 * (`h = f·h0`, `h0 = W / Σ aspect·f`), so its area is exactly `f²` of a 1×
 * tile's and nothing is cropped. A row's height is its tallest tile; smaller
 * tiles sit at the top. Equal factors in a row are the plain justified row.
 */
function rowsCandidate(
  aspects: readonly number[],
  factors: readonly number[],
  lens: readonly number[],
  boxW: number,
  boxH: number,
): Candidate {
  const rowUnit: number[] = []
  const heights: number[] = []
  let i = 0
  for (const len of lens) {
    let weighted = 0
    let tallest = 0
    for (let k = 0; k < len; k++) {
      const f = factors[i + k] ?? 1
      weighted += (aspects[i + k] ?? DEFAULT_ASPECT) * f
      tallest = Math.max(tallest, f)
    }
    const h0 = boxW / weighted
    rowUnit.push(h0)
    heights.push(h0 * tallest)
    i += len
  }
  const total = heights.reduce((a, b) => a + b, 0)
  const scale = total > boxH ? boxH / total : 1
  const tiles: SizedTileRect[] = []
  let y = 0
  i = 0
  lens.forEach((len, r) => {
    const unit = (rowUnit[r] ?? 0) * scale
    let x = 0
    for (let k = 0; k < len; k++) {
      const h = unit * (factors[i + k] ?? 1)
      const w = (aspects[i + k] ?? DEFAULT_ASPECT) * h
      tiles.push({ x, y, w, h })
      x += w
    }
    y += (heights[r] ?? 0) * scale
    i += len
  })
  return {
    kind: 'rows',
    rowCount: lens.length,
    wallW: boxW * scale,
    wallH: y,
    tiles,
    area: totalArea(tiles),
    error: ratioError(tiles, factors),
  }
}

/**
 * The biggest tile as a block on one side, the rest justified in the strip
 * beside it. The strip's rows stack to exactly the block's height `Hb`; its
 * width is what the block leaves, `Ws = W − aBig·Hb`, each row `Ws / ΣA` tall,
 * so `Hb = Ws · stack` with `stack = Σ 1/ΣA` — solved for `Hb` below.
 */
function blockCandidate(
  aspects: readonly number[],
  factors: readonly number[],
  big: number,
  lens: readonly number[],
  boxW: number,
  boxH: number,
): Candidate {
  const rest: number[] = []
  aspects.forEach((_, i) => {
    if (i !== big) rest.push(i)
  })
  const restAspects = rest.map((i) => aspects[i] ?? DEFAULT_ASPECT)
  let stack = 0
  let i = 0
  for (const len of lens) {
    stack += 1 / sumAspects(restAspects, i, len)
    i += len
  }
  const aBig = aspects[big] ?? DEFAULT_ASPECT
  const blockH = (boxW * stack) / (1 + aBig * stack)
  const stripW = boxW - aBig * blockH
  const scale = blockH > boxH ? boxH / blockH : 1
  // The block goes on the side the camera's own position favours.
  const left = big < aspects.length / 2
  const stripX = left ? aBig * blockH * scale : 0
  const placed: SizedTileRect[] = aspects.map(() => NO_RECT)
  placed[big] = { x: left ? 0 : stripW * scale, y: 0, w: aBig * blockH * scale, h: blockH * scale }
  let y = 0
  i = 0
  for (const len of lens) {
    const rowH = (stripW / sumAspects(restAspects, i, len)) * scale
    let x = stripX
    for (let k = 0; k < len; k++) {
      const idx = rest[i + k] ?? 0
      const w = (aspects[idx] ?? DEFAULT_ASPECT) * rowH
      placed[idx] = { x, y, w, h: rowH }
      x += w
    }
    y += rowH
    i += len
  }
  return {
    kind: 'block',
    rowCount: lens.length,
    wallW: boxW * scale,
    wallH: blockH * scale,
    tiles: placed,
    area: totalArea(placed),
    error: ratioError(placed, factors),
  }
}

/** Closer to the requested ratios; on a tie more tile area; then fewer rows,
 *  then rows over a block — iteration order never decides. */
function isBetter(next: Candidate, best: Candidate): boolean {
  if (next.error < best.error - ERROR_TIE) return true
  if (best.error < next.error - ERROR_TIE) return false
  const scale = Math.max(next.area, best.area, 1)
  if (next.area - best.area > scale * EPSILON) return true
  if (best.area - next.area > scale * EPSILON) return false
  if (next.rowCount !== best.rowCount) return next.rowCount < best.rowCount
  return next.kind === 'rows' && best.kind === 'block'
}

/**
 * Pack `tiles` in `boxW × boxH`. No tile is cropped and each keeps its aspect;
 * a tile of factor `f` aims at `f²` times a 1× tile's area. Tile order is the
 * caller's order. A missing or invalid aspect is 16:9, a bad factor 1×.
 */
export function packSizedWall(tiles: readonly SizedTile[], boxW: number, boxH: number): SizedWall {
  const n = tiles.length
  if (n === 0 || boxW <= 0 || boxH <= 0) return EMPTY_WALL
  const aspects = tiles.map((t) => (Number.isFinite(t.aspect) && t.aspect > 0 ? t.aspect : DEFAULT_ASPECT))
  const factors = tiles.map((t) => normalizeFactor(t.factor))

  const all: Candidate[] = partitions(n, factors).map((lens) => rowsCandidate(aspects, factors, lens, boxW, boxH))
  const maxFactor = Math.max(...factors)
  if (n >= 2 && maxFactor > Math.min(...factors) + EPSILON) {
    const big = factors.indexOf(maxFactor)
    const restFactors = factors.filter((_, i) => i !== big)
    for (const lens of partitions(n - 1, restFactors)) {
      all.push(blockCandidate(aspects, factors, big, lens, boxW, boxH))
    }
  }

  const bestArea = all.reduce((a, c) => Math.max(a, c.area), 0)
  let best: Candidate | null = null
  for (const c of all) {
    if (c.area < bestArea * MIN_FILL) continue
    if (best === null || isBetter(c, best)) best = c
  }
  if (best === null) return EMPTY_WALL
  return { kind: best.kind, wallW: best.wallW, wallH: best.wallH, tiles: best.tiles, error: best.error }
}

/** The wall for cameras by id: each camera's stored factor (the phone's column
 *  cap applied) and aspect, packed, and keyed back by id. */
export function packCustomWall(
  devices: readonly number[],
  aspects: Readonly<Record<string, number>>,
  sizes: TileSizes,
  boxW: number,
  boxH: number,
): CustomWall {
  const factors = effectiveFactors(
    devices.map((id) => sizes[String(id)] ?? 1),
    boxW,
    boxH,
  )
  const wall = packSizedWall(
    devices.map((id, i) => ({ aspect: aspects[String(id)] ?? DEFAULT_ASPECT, factor: factors[i] ?? 1 })),
    boxW,
    boxH,
  )
  return {
    wallW: wall.wallW,
    wallH: wall.wallH,
    placements: devices.map((deviceId, i) => ({ deviceId, ...(wall.tiles[i] ?? NO_RECT) })),
  }
}
