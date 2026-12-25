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

/** The length that forgives only two neighbours swapped ("faor" for "faro"): with another letter it is another word ("list", "lost"). */
const SWAP_ONLY = 4

/** From this many letters a word may have two mistakes, and its first letter may be one of them. */
const MIN_LONG = 8

/** From this many letters a mistake is also forgiven in a word still being typed ("orolgia" for "orologiai"). */
const MIN_LOOSE_PREFIX = 5

/** Two words of the query are also tried as one ("spider man" for "Spiderman") when the first has this many letters: "la m" is not "lam". */
const MIN_JOINED = 3

/** The parts of a text between two spaces, each split where a letter or digit is not: "Spider-Man" is one chunk of two words. */
function chunksOf(text: string): readonly (readonly string[])[] {
  return foldText(text)
    .split(/\s+/u)
    .map((chunk) => chunk.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== ''))
    .filter((parts) => parts.length > 0)
}

/** The words of a text: an apostrophe, a dash or a dot separates two, which also count joined ("spider", "man" and "spiderman"). */
function wordsOf(text: string): readonly string[] {
  return chunksOf(text).flatMap((parts) => (parts.length > 1 ? [...parts, parts.join('')] : parts))
}

/** Splitting is much of the work, and a list is searched again at every key: the words of the last list searched are kept, no others. */
let keptWords: ReadonlyMap<string, readonly string[]> = new Map()

/** How many mistakes a query word may have. */
function toleranceOf(word: string): number {
  if (word.length <= SWAP_ONLY || /\p{N}/u.test(word)) return 0
  return word.length < MIN_LONG ? 1 : 2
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

/** The same letters but for two neighbours swapped. */
function isOneSwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i += 1
  return i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}

/** People get the first letter right, or swap it with the second. Another first letter is another word ("park", "dark"). */
function startsAlike(query: string, word: string): boolean {
  return query[0] === word[0] || (query[0] === word[1] && query[1] === word[0])
}

/** The cost of one query word against one word of the text, or `null`. */
function wordCost({ text: query, tolerance, swapOnly }: QueryWord, word: string): number | null {
  if (word.startsWith(query)) return word.length === query.length ? 0 : PREFIX_COST
  if (swapOnly) return isOneSwap(query, word) ? MISTAKE_COST : null
  if (tolerance === 0 || word.length < SWAP_ONLY || word.length < query.length - tolerance) return null
  if (query.length < MIN_LONG && !startsAlike(query, word)) return null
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
  readonly swapOnly: boolean
}

/** Neighbouring words of the query read as one: `count` words from the one it is listed under. */
interface JoinedWords {
  readonly count: number
  readonly word: QueryWord
  /** Added to its cost: words a space separates are two words first. */
  readonly extra: number
}

interface QueryStep {
  readonly word: QueryWord
  readonly joined: readonly JoinedWords[]
}

const exactly = (text: string): QueryWord => ({ text, tolerance: 0, swapOnly: false })
const forgiving = (text: string): QueryWord => ({ text, tolerance: toleranceOf(text), swapOnly: text.length === SWAP_ONLY && !/\p{N}/u.test(text) })

function parseQuery(query: string): readonly QueryStep[] {
  const chunks = chunksOf(query)
  const words = chunks.flat()
  const chunkAt = new Map<number, readonly string[]>()
  let at = 0
  for (const parts of chunks) {
    if (parts.length > 1) chunkAt.set(at, parts)
    at += parts.length
  }
  return words.map((text, i) => {
    const chunk = chunkAt.get(i)
    const next = words[i + 1]
    return {
      word: forgiving(text),
      joined: [
        ...(chunk === undefined ? [] : [{ count: chunk.length, word: forgiving(chunk.join('')), extra: 0 }]),
        ...(next === undefined || text.length < MIN_JOINED ? [] : [{ count: 2, word: exactly(text + next), extra: PREFIX_COST }]),
      ],
    }
  })
}

/** The cost of a query word against the closest word of the text; `Infinity` = none. */
function closest(words: readonly string[], query: QueryWord): number {
  let best = Infinity
  for (const word of words) {
    const cost = wordCost(query, word)
    if (cost !== null && cost < best) best = cost
    if (best === 0) break
  }
  return best
}

function scoreWords(words: readonly string[], query: readonly QueryStep[]): number | null {
  // From the last word back: `rest[i]` is the least the words from `i` on cost.
  const rest = new Array<number>(query.length + 1).fill(0)
  for (let i = query.length - 1; i >= 0; i -= 1) {
    const step = query[i]
    if (step === undefined) continue
    let best = closest(words, step.word) + (rest[i + 1] ?? Infinity)
    for (const { count, word, extra } of step.joined) {
      if (best > 0) best = Math.min(best, closest(words, word) + extra + (rest[i + count] ?? Infinity))
    }
    rest[i] = best
  }
  const total = rest[0] ?? 0
  return total === Infinity ? null : total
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
  if (parsed.length === 0) {
    keptWords = new Map()
    return items
  }
  const words = new Map<string, readonly string[]>()
  const scoreOf = (text: string): number | null => {
    const split = words.get(text) ?? keptWords.get(text) ?? wordsOf(text)
    words.set(text, split)
    return scoreWords(split, parsed)
  }
  const found = items.flatMap((item) => {
    const given = textOf(item)
    const texts = typeof given === 'string' ? [given] : given
    const scores = texts.flatMap((text) => {
      const score = text === null || text === undefined ? null : scoreOf(text)
      return score === null ? [] : [score]
    })
    return scores.length === 0 ? [] : [{ item, score: Math.min(...scores) }]
  })
  keptWords = words
  return found.sort((a, b) => a.score - b.score).map((f) => f.item)
}
