/**
 * timeline-date-range — how far back the camera's date panel has READ footage.
 *
 * The month strip starts one year deep (`MONTHS_CHUNK`) and reaches further back one more year
 * at a time, only when the operator scrolls to its oldest month — the hub keeps what it keeps,
 * so there is no fixed limit, only "the next year held nothing" (`olderChunkEmpty`). A day the
 * page was opened on (`?at=`) older than the loaded range asks for its own year up front, so its
 * month is never drawn dimmed for a read that was never made.
 */
import { startOfLocalDay } from '../../../lib/local-day.js'

/** The span of one footage read, in months. */
export const MONTHS_CHUNK = 12

/** Local first-of-month midnight, `monthsBack` months before `nowMs`'s month. */
export function rangeStartMs(nowMs: number, monthsBack: number): number {
  const d = new Date(nowMs)
  return new Date(d.getFullYear(), d.getMonth() - monthsBack, 1, 0, 0, 0, 0).getTime()
}

/** The smallest whole number of chunks (at least one) whose range reaches `dayMs`. */
export function monthsBackCovering(nowMs: number, dayMs: number): number {
  const now = new Date(startOfLocalDay(nowMs))
  const day = new Date(dayMs)
  const months = (now.getFullYear() - day.getFullYear()) * 12 + (now.getMonth() - day.getMonth())
  if (months <= MONTHS_CHUNK) return MONTHS_CHUNK
  return Math.ceil(months / MONTHS_CHUNK) * MONTHS_CHUNK
}

/**
 * The read for `monthsBack` months answered and its newest-to-oldest extra chunk held no day at
 * all: the hub has nothing older, so scrolling to the strip's end asks no further.
 */
export function olderChunkEmpty(days: ReadonlySet<number>, nowMs: number, monthsBack: number): boolean {
  if (monthsBack <= MONTHS_CHUNK) return false
  const chunkNewestEdge = rangeStartMs(nowMs, monthsBack - MONTHS_CHUNK)
  for (const day of days) if (day < chunkNewestEdge) return false
  return true
}
