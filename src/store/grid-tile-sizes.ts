/**
 * grid-tile-sizes — the Custom wall's size factors as a saved grid stores them.
 *
 * ACCOUNT level: they are part of the saved grid's options
 * (`Grid.options.tileSizes`, inside the already-declared `@dominevo/v2/grids`
 * document, synced with the other grid options). KEYED BY ORIENTATION — a phone
 * upright and on its side are two walls — each orientation a map of device id →
 * factor. A factor of 1× is the default and is stored as absence.
 *
 * Which LAYOUT MODE an orientation shows (Auto / N columns / Custom) is the
 * device's, in `grid-local-store` (`layout`, `layoutPortrait`).
 *
 * Pure — the store glue lives in `grid-store`.
 */
import { normalizeFactor, type TileSizes } from '../grid/tile-sizes.js'

export type Orientation = 'portrait' | 'landscape'
export const ORIENTATIONS: readonly Orientation[] = ['landscape', 'portrait']

/** The stored shape: loosely typed on disk, normalised by {@link resolveTileSizes}. */
export interface StoredTileSizes {
  readonly portrait?: Readonly<Record<string, number>>
  readonly landscape?: Readonly<Record<string, number>>
}

/** The orientation of a box (a square counts as landscape). */
export function orientationOf(width: number, height: number): Orientation {
  return height > width ? 'portrait' : 'landscape'
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** One orientation's map, validated: only finite factors above 1× survive. */
function parseSizes(raw: unknown): TileSizes {
  if (!isRecord(raw)) return {}
  const out: Record<string, number> = {}
  for (const [id, value] of Object.entries(raw)) {
    const f = normalizeFactor(value)
    if (f > 1) out[id] = f
  }
  return out
}

/** The factors a grid stores for one orientation (never throws, never null). */
export function resolveTileSizes(options: { readonly tileSizes?: unknown } | undefined, orientation: Orientation): TileSizes {
  const stored = options?.tileSizes
  if (!isRecord(stored)) return {}
  return parseSizes(stored[orientation])
}

/** The options' `tileSizes` with ONE orientation replaced. 1× entries are
 *  dropped; an empty orientation disappears; nothing left ⇒ `undefined`. */
export function withTileSizes(
  options: { readonly tileSizes?: unknown } | undefined,
  orientation: Orientation,
  sizes: TileSizes,
): StoredTileSizes | undefined {
  const next: { portrait?: TileSizes; landscape?: TileSizes } = {}
  for (const o of ORIENTATIONS) {
    const current = o === orientation ? parseSizes(sizes) : resolveTileSizes(options, o)
    if (Object.keys(current).length > 0) next[o] = current
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/** "Copy from landscape / portrait": the other orientation's factors, for the
 *  cameras still on the wall. */
export function copyTileSizes(
  options: { readonly tileSizes?: unknown } | undefined,
  from: Orientation,
  deviceIds: readonly number[],
): TileSizes {
  const source = resolveTileSizes(options, from)
  const out: Record<string, number> = {}
  for (const id of deviceIds) {
    const f = source[String(id)]
    if (f !== undefined) out[String(id)] = f
  }
  return out
}
