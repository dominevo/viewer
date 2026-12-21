/**
 * chip-selection-model — the toggling rules of the kit's multi-choice controls (`WeekdayChips`,
 * `MultiSelectSheet`), pure.
 */

/**
 * `selected` with `value` flipped, keeping the order of `universe` (the options as listed). A value that is
 * the last one standing is not removed when `min` is 1: a repeat on no weekday means nothing, so the chip
 * stays. A value outside `universe` is ignored.
 */
export function toggleMember<T>(selected: readonly T[], value: T, universe: readonly T[], min = 0): readonly T[] {
  if (!universe.includes(value)) return selected
  const on = selected.includes(value)
  if (on && selected.length <= min) return selected
  const next = on ? selected.filter((v) => v !== value) : [...selected, value]
  return universe.filter((v) => next.includes(v))
}
