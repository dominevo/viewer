/**
 * The size editor's draft (planning#1211): a local copy of one orientation's
 * factors, edited freely and written ONCE.
 *
 * Pure state, no React and no store: the screen holds a {@link SizeDraft},
 * feeds it the reducers below and, on Done, writes what {@link settleDraft}
 * returns. Cancel returns the saved state and NO write, so a settings surface
 * never persists from a per-row control (the Save/Discard rule).
 */
import { normalizeFactor, type TileSizes } from './tile-sizes.js'
import type { GridLayout } from '../store/grid-store.js'

export interface SizeDraft {
  /** What the grid stored when the editor opened — Cancel goes back to it. */
  readonly saved: TileSizes
  /** The factors being edited (1× is absent, as in storage). */
  readonly draft: TileSizes
}

/** The outcome of Done / Cancel: the next state and the ONE write, if any. */
export interface SettledDraft {
  readonly next: SizeDraft
  /** The factors to persist, or `null` when nothing is to be written. */
  readonly write: TileSizes | null
}

function clean(sizes: TileSizes): TileSizes {
  const out: Record<string, number> = {}
  for (const [id, value] of Object.entries(sizes)) {
    const f = normalizeFactor(value)
    if (f > 1) out[id] = f
  }
  return out
}

function same(a: TileSizes, b: TileSizes): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => a[k] === b[k])
}

/** Open the editor on the stored factors. */
export function openDraft(saved: TileSizes): SizeDraft {
  const base = clean(saved)
  return { saved: base, draft: base }
}

/** The draft differs from what is stored. */
export function isDirty(state: SizeDraft): boolean {
  return !same(state.saved, state.draft)
}

/** Set one camera's factor in the draft (1× removes the entry). */
export function setFactor(state: SizeDraft, deviceId: number | string, factor: number): SizeDraft {
  const key = String(deviceId)
  const f = normalizeFactor(factor)
  const draft: Record<string, number> = { ...state.draft }
  if (f > 1) draft[key] = f
  else delete draft[key]
  return { saved: state.saved, draft }
}

/** "Reset all sizes": every camera back to 1× in the DRAFT. Nothing is
 *  written until Done, and Cancel still restores the saved factors. */
export function resetAll(state: SizeDraft): SizeDraft {
  return { saved: state.saved, draft: {} }
}

/** "Copy from the other orientation": replace the draft with `source`. */
export function replaceDraft(state: SizeDraft, source: TileSizes): SizeDraft {
  return { saved: state.saved, draft: clean(source) }
}

/**
 * Done saves once, Cancel restores. After Done the draft IS the saved state,
 * so a second Done writes nothing; Cancel drops the draft and never writes.
 */
export function settleDraft(state: SizeDraft, action: 'done' | 'cancel'): SettledDraft {
  if (action === 'cancel') return { next: { saved: state.saved, draft: state.saved }, write: null }
  if (!isDirty(state)) return { next: state, write: null }
  return { next: { saved: state.draft, draft: state.draft }, write: state.draft }
}

/**
 * The layout mode Done leaves an orientation on (planning#1258): the sizes are
 * drawn only in `custom`, so any factor above 1x switches to it, and a Reset
 * all that leaves none takes a `custom` orientation back to `auto`.
 * `null` = leave the layout as it is.
 */
export function layoutAfterDone(current: GridLayout, sizes: TileSizes): GridLayout | null {
  const any = Object.keys(clean(sizes)).length > 0
  if (any) return current === 'custom' ? null : 'custom'
  return current === 'custom' ? 'auto' : null
}
