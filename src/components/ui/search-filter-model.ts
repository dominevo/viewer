/** The selection rule of `FilterChips`, pure: single select replaces (and a second press clears), multi toggles. */
export type ChipSelectMode = 'single' | 'multi'

export function toggleChip(selected: readonly string[], id: string, mode: ChipSelectMode): readonly string[] {
  const has = selected.includes(id)
  if (mode === 'single') return has ? [] : [id]
  return has ? selected.filter((s) => s !== id) : [...selected, id]
}

/** Case- and accent-insensitive "does this text contain the query"; an empty query matches everything. */
export function matchesQuery(text: string, query: string): boolean {
  const q = foldText(query.trim())
  return q === '' || foldText(text).includes(q)
}

/** Lower case, without accents: the one folding of `matchesQuery` and the fuzzy search. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}
