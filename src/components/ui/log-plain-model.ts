/**
 * `LogView`'s plain mode, pure (planning#1577): text into lines, lines into rows, the search, and what a scroll means.
 *
 * The first and the last line are open: a file read in pieces is cut anywhere, so a piece added at either end joins the
 * line it touches. A line keeps its id when that happens, which is what holds the reader's place.
 */
import { TAIL_THRESHOLD } from './log-view-model.js'

export interface PlainLogLine {
  /** Grows from the first line to the last; never reused. */
  readonly id: number
  readonly text: string
}

const FIRST_ID = 0

/** A whole text, or the piece of it that was read first. */
export function plainLogLines(text: string): readonly PlainLogLine[] {
  return text.split('\n').map((line, i) => ({ id: FIRST_ID + i, text: line }))
}

/** The text that follows what `lines` holds: what a growing file gained. */
export function appendLogText(lines: readonly PlainLogLine[], text: string): readonly PlainLogLine[] {
  const last = lines.at(-1)
  if (last === undefined) return plainLogLines(text)
  if (text === '') return lines
  const [joined = '', ...rest] = text.split('\n')
  return [...lines.slice(0, -1), { id: last.id, text: last.text + joined }, ...rest.map((line, i) => ({ id: last.id + 1 + i, text: line }))]
}

/** The text that comes before what `lines` holds: the earlier part of a long file. */
export function prependLogText(lines: readonly PlainLogLine[], text: string): readonly PlainLogLine[] {
  const first = lines[0]
  if (first === undefined) return plainLogLines(text)
  if (text === '') return lines
  const pieces = text.split('\n')
  const before = pieces.slice(0, -1)
  const joined = pieces.at(-1) ?? ''
  return [...before.map((line, i) => ({ id: first.id - before.length + i, text: line })), { id: first.id, text: joined + first.text }, ...lines.slice(1)]
}

/** One drawn row: a line, or a piece of a very long one. */
export interface PlainLogRow {
  readonly key: string
  readonly lineId: number
  readonly lineIndex: number
  /** Where the row starts in its line. */
  readonly offset: number
  readonly text: string
}

/** A line longer than this is drawn in pieces: one text of a megabyte (a minified file) freezes the layout. */
export const ROW_CHARS = 2000

const HIGH_SURROGATE = /[\uD800-\uDBFF]/

/** Where the row that starts at `from` ends, never between the two halves of one character. */
function rowEnd(text: string, from: number): number {
  const end = Math.min(text.length, from + ROW_CHARS)
  return end < text.length && HIGH_SURROGATE.test(text.charAt(end - 1)) ? end + 1 : end
}

function lineRows(line: PlainLogLine, lineIndex: number): readonly PlainLogRow[] {
  const text = line.text.endsWith('\r') ? line.text.slice(0, -1) : line.text
  const row = (offset: number, end: number): PlainLogRow => ({ key: `${line.id}:${offset}`, lineId: line.id, lineIndex, offset, text: text.slice(offset, end) })
  if (text.length <= ROW_CHARS) return [row(0, text.length)]
  const rows: PlainLogRow[] = []
  for (let from = 0; from < text.length; from = rowEnd(text, from)) rows.push(row(from, rowEnd(text, from)))
  return rows
}

/** The rows to draw. The empty line after a last newline is not one. */
export function plainRows(lines: readonly PlainLogLine[]): readonly PlainLogRow[] {
  const shown = lines.at(-1)?.text === '' ? lines.slice(0, -1) : lines
  return shown.flatMap(lineRows)
}

export interface PlainLogMatch {
  readonly lineId: number
  readonly lineIndex: number
  readonly start: number
  readonly end: number
}

/** A search stops here. High enough that the first letter typed in a part of a megabyte still finds the ones near the reader. */
export const MAX_MATCHES = 50_000

/** Every occurrence of `query`, read as plain text whatever its case, from the first line to the last. */
export function findMatches(lines: readonly PlainLogLine[], query: string): readonly PlainLogMatch[] {
  if (query === '') return []
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const found: PlainLogMatch[] = []
  for (const [lineIndex, line] of lines.entries()) {
    for (const hit of line.text.matchAll(pattern)) {
      found.push({ lineId: line.id, lineIndex, start: hit.index, end: hit.index + hit[0].length })
      if (found.length === MAX_MATCHES) return found
    }
  }
  return found
}

/** The next (or previous) match, round the ends; -1 with none. */
export function stepMatch(matches: readonly PlainLogMatch[], position: number, step: 1 | -1): number {
  return matches.length === 0 ? -1 : (position + step + matches.length) % matches.length
}

/** The first match at or below a line; with none below, the last above. */
export function matchFrom(matches: readonly PlainLogMatch[], lineId: number): number {
  const below = matches.findIndex((m) => m.lineId >= lineId)
  return below === -1 ? matches.length - 1 : below
}

/** Where a match is now, after lines were added on either side; -1 when it is gone. */
export function matchPosition(matches: readonly PlainLogMatch[], match: PlainLogMatch): number {
  return matches.findIndex((m) => m.lineId === match.lineId && m.start === match.start)
}

/** The part of a match that one row draws, in that row's own offsets. */
export interface PlainRowMark {
  readonly start: number
  readonly end: number
  /** Which match it is. */
  readonly match: number
}

export function rowMarks(rows: readonly PlainLogRow[], matches: readonly PlainLogMatch[]): ReadonlyMap<string, readonly PlainRowMark[]> {
  const marks = new Map<string, readonly PlainRowMark[]>()
  let from = 0
  for (const row of rows) {
    const rowTo = row.offset + row.text.length
    while (from < matches.length && isBefore(matches[from], row)) from += 1
    const own: PlainRowMark[] = []
    for (let i = from; i < matches.length; i += 1) {
      const match = matches[i]
      if (match === undefined || match.lineId !== row.lineId || match.start >= rowTo) break
      own.push({ start: Math.max(0, match.start - row.offset), end: Math.min(rowTo, match.end) - row.offset, match: i })
    }
    if (own.length > 0) marks.set(row.key, own)
  }
  return marks
}

function isBefore(match: PlainLogMatch | undefined, row: PlainLogRow): boolean {
  return match !== undefined && (match.lineId < row.lineId || (match.lineId === row.lineId && match.end <= row.offset))
}

/** Where a match starts. */
export type PlainMatchStart = Pick<PlainLogMatch, 'lineId' | 'start'>

/** The row on which a match starts; -1 with none. */
export function rowOfMatch(rows: readonly PlainLogRow[], match: PlainMatchStart): number {
  let low = 0
  let high = rows.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const row = rows[mid]
    if (row === undefined) return -1
    if (row.lineId === match.lineId && row.offset <= match.start && match.start < row.offset + row.text.length) return mid
    if (row.lineId < match.lineId || (row.lineId === match.lineId && row.offset < match.start)) low = mid + 1
    else high = mid - 1
  }
  return -1
}

/** One scroll event: where the view was, where it is, and what is left below. */
export interface ScrollStep {
  readonly from: number
  readonly to: number
  readonly distanceFromEnd: number
}

export const nearEnd = ({ distanceFromEnd }: ScrollStep): boolean => distanceFromEnd <= TAIL_THRESHOLD

/** Going up stops the follow and reaching the end resumes it. Text that arrives below moves nobody, so it does neither. */
export function followAfterScroll(following: boolean, step: ScrollStep): boolean {
  if (following) return !(step.to < step.from && !nearEnd(step))
  return step.to > step.from && nearEnd(step)
}

/** How near the top (px) the earlier lines are asked for. */
const EARLIER_WITHIN = 240

export function earlierWanted({ from, to }: ScrollStep): boolean {
  return to < from && to <= EARLIER_WITHIN
}
