/** What the fixed Save / Discard bar of a screen scroller shows for the forms registered with it, pure (planning#1801). */

export interface SaveEntry {
  /** How many changes wait; `null` for a bar that only brings its own line. */
  readonly pending: number | null
  readonly message?: string
  /** Something to save or to discard. */
  readonly dirty: boolean
  readonly saving: boolean
  /** Save rests. */
  readonly invalid: boolean
  readonly testID?: string
}

/** One bar for every form of the page: the counts add up, and one field that is not a value rests Save for all. */
export function combineSaveEntries(entries: readonly SaveEntry[]): SaveEntry | null {
  const first = entries[0]
  if (first === undefined) return null
  if (entries.length === 1) return first
  const counts = entries.flatMap((entry) => (entry.pending === null ? [] : [entry.pending]))
  const pending = counts.length === 0 ? null : counts.reduce((sum, count) => sum + count, 0)
  // With nothing counted, the line one of them brought says why the bar is there.
  const message = pending === null || pending === 0 ? entries.find((entry) => entry.message !== undefined)?.message : undefined
  return {
    pending,
    ...(message === undefined ? {} : { message }),
    dirty: entries.some((entry) => entry.dirty),
    saving: entries.some((entry) => entry.saving),
    invalid: entries.some((entry) => entry.invalid && entry.dirty),
  }
}

/** True when two views draw the same bar. */
export function sameSaveEntry(a: SaveEntry | null, b: SaveEntry | null): boolean {
  if (a === null || b === null) return a === b
  return a.pending === b.pending && a.message === b.message && a.dirty === b.dirty && a.saving === b.saving && a.invalid === b.invalid && a.testID === b.testID
}
