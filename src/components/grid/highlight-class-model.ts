/**
 * The highlight class picker's decisions over the shared selector: the rows,
 * what a selection becomes, and what the chip says. The stored shape (empty =
 * any class) stays `shared/highlight-classes.ts`'s.
 */
import type { SelectorOption } from '@dominevo/ui-library/headless'

export function highlightClassOptions(
  classes: readonly string[],
  labelOf: (cls: string) => string,
): readonly SelectorOption[] {
  return classes.map((cls) => ({ value: cls, label: labelOf(cls) }))
}

/** A selector value back to the class list: known classes only, in the vocabulary's order. */
export function highlightClassPick(classes: readonly string[], picked: readonly string[]): string[] {
  return classes.filter((cls) => picked.includes(cls))
}

/** The chip's answer: "All" when every class is ticked, else how many. */
export function highlightClassesValue(ticked: readonly string[], total: number, allLabel: string): string {
  return ticked.length === total ? allLabel : String(ticked.length)
}
