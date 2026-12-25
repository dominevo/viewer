/**
 * A search that forgives typing mistakes, pure. Beside `matchesQuery` (the exact letters, in order), for lists of titles a
 * person types from memory. Every word of the query must match a word of the text: whole, as its beginning, or within a
 * few mistakes (a wrong, missing, extra letter, or two neighbours swapped). The kinder a rule, the more it finds by
 * chance, so short words and anything with a digit get no tolerance.
 */
import { foldText } from './search-filter-model.js'

/** Costs of one query word, per kind of match. Any mistake costs more than any number of beginnings in a usual query. */
const PREFIX_COST = 1
const MISTAKE_COST = 10

/** A word shorter than this, typed or in the text, gets no tolerance: one letter off is another word. */
const MIN_FORGIVEN = 4

/** From this many letters a mistake is also forgiven in a word still being typed ("orolgia" for "orologiai"). */
const MIN_LOOSE_PREFIX = 5

/** Splitting is most of the work, and a list is searched again at every key with the same texts: their words are kept. */
const KEPT_TEXTS = 10_000
const keptWords = new Map<string, readonly string[]>()

/** Letters, digits and nothing else make a word: an apostrophe, a dash or a colon separates two. */
function wordsOf(text: string): readonly string[] {
  const kept = keptWords.get(text)
  if (kept !== undefined) return kept
  const words = foldText(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '')
  if (keptWords.size >= KEPT_TEXTS) keptWords.clear()
  keptWords.set(text, words)
  return words
}

/** How many mistakes a query word may have. */
function toleranceOf(word: string): number {
  if (word.length < MIN_FORGIVEN || /\p{N}/u.test(word)) return 0
  return word.length < 8 ? 1 : 2
}

interface Distance {
  readonly whole: number
  /** The distance to the closest beginning of the word. */
  readonly prefix: number
}

/**
 * Edits from `a` to `b`, a swap of two neighbours counting as one; `null` as soon as `max` cannot be met. Only the
 * cells within `max` of the diagonal are worked out: any other is already too far.
 */
function distance(a: string, b: string, max: number): Distance | null {
  const far = max + 1
  let beforeLast: readonly number[] = []
  let last: readonly number[] = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Array<number>(b.length + 1).fill(far)
    row[0] = i
    let best = i
    for (let j = Math.max(1, i - max); j <= Math.min(b.length, i + max); j += 1) {
      const same = a[i - 1] === b[j - 1]
      let cost = Math.min((last[j] ?? far) + 1, (row[j - 1] ?? far) + 1, (last[j - 1] ?? far) + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, (beforeLast[j - 2] ?? far) + 1)
      row[j] = cost
      if (cost < best) best = cost
    }
    if (best > max) return null
    beforeLast = last
    last = row
  }
  return { whole: last[b.length] ?? far, prefix: Math.min(...last) }
}

/** A letter the word does not have at all is a mistake each time: most words are ruled out here, without the distance. */
function tooManyForeignLetters(query: string, word: string, max: number): boolean {
  let foreign = 0
  for (const letter of query) {
    if (!word.includes(letter)) foreign += 1
    if (foreign > max) return true
  }
  return false
}

/** The cost of one query word against one word of the text, or `null`. */
function wordCost(query: string, word: string, tolerance: number): number | null {
  if (word.startsWith(query)) return word.length === query.length ? 0 : PREFIX_COST
  if (tolerance === 0 || word.length < MIN_FORGIVEN || word.length < query.length - tolerance) return null
  const loosePrefix = query.length >= MIN_LOOSE_PREFIX && word[0] === query[0]
  if (!loosePrefix && word.length > query.length + tolerance) return null
  if (tooManyForeignLetters(query, word, tolerance)) return null
  const d = distance(query, loosePrefix ? word.slice(0, query.length + tolerance) : word, tolerance)
  if (d === null) return null
  const isWhole = word.length <= query.length + tolerance && d.whole <= tolerance
  if (isWhole) return d.whole * MISTAKE_COST
  return loosePrefix && d.prefix <= tolerance ? d.prefix * MISTAKE_COST + PREFIX_COST : null
}

interface QueryWord {
  readonly text: string
  readonly tolerance: number
}

function parseQuery(query: string): readonly QueryWord[] {
  return wordsOf(query).map((text) => ({ text, tolerance: toleranceOf(text) }))
}

function scoreWords(words: readonly string[], query: readonly QueryWord[]): number | null {
  let total = 0
  for (const q of query) {
    let best: number | null = null
    for (const word of words) {
      const cost = wordCost(q.text, word, q.tolerance)
      if (cost !== null && (best === null || cost < best)) best = cost
      if (best === 0) break
    }
    if (best === null) return null
    total += best
  }
  return total
}

/** How well `text` answers `query`: `0` is best, higher is worse, `null` = no match. An empty query answers 0. */
export function fuzzyScore(text: string, query: string): number | null {
  return scoreWords(wordsOf(text), parseQuery(query))
}

/**
 * The items that match, best first, equal ones in their original order; an empty query returns every item as it was.
 * `textOf` may give several texts (the title and the original title): the best one counts, an absent one is skipped.
 */
export function fuzzySearch<T>(items: readonly T[], query: string, textOf: (item: T) => string | readonly (string | null | undefined)[]): readonly T[] {
  const parsed = parseQuery(query)
  if (parsed.length === 0) return items
  const found = items.flatMap((item) => {
    const given = textOf(item)
    const texts = typeof given === 'string' ? [given] : given
    const scores = texts.flatMap((text) => {
      const score = text === null || text === undefined ? null : scoreWords(wordsOf(text), parsed)
      return score === null ? [] : [score]
    })
    return scores.length === 0 ? [] : [{ item, score: Math.min(...scores) }]
  })
  return found.sort((a, b) => a.score - b.score).map((f) => f.item)
}
