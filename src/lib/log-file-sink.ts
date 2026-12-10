/**
 * log-file-sink — the app's log, on the device, bounded.
 *
 * The hub only ever sees what was shipped: nothing from a session that never
 * connected, and nothing a crash tore down before the 4 s ship interval. This
 * keeps every entry the ring buffer keeps in files the operator can share from
 * Settings → Logs (planning#1110).
 *
 * ## Shape
 *
 * - **Segments**, named `dominevo-<launch ms>-<nnnn>.log`, so sorting the names
 *   is sorting by time, across launches.
 * - **One writer, whole-file writes.** The file-system module this app ships
 *   has no append, so the open segment is held in memory and rewritten on each
 *   flush; a segment is small enough for that to be cheap, and a closed one is
 *   never touched again. A launch always opens a new segment, so nothing is
 *   ever read back in order to be extended.
 * - **Two bounds, both in bytes.** A segment rolls before it would pass
 *   `segmentMaxBytes`; after a roll the oldest segments are removed until the
 *   closed ones plus one full open segment fit `totalMaxBytes`. The set on disk
 *   therefore never exceeds the total, whatever the open segment does next.
 * - **Bounded in memory too.** Lines wait for the flush in a buffer capped at
 *   two segments; past that the oldest are dropped and counted, so a disk that
 *   refuses writes cannot grow the heap.
 *
 * The store is injected: this module has no native import and runs in node.
 */
import { utf8Length } from './log-ship-policy.js'
import { logEntryToLine, type LogEntry, type LogSink } from './logger.js'

/** The directory the segments live in, reduced to what the sink needs. Names are bare file names. */
export interface LogFileStore {
  readonly list: () => Promise<readonly string[]>
  /** Bytes on disk; null when unknown. */
  readonly size: (name: string) => Promise<number | null>
  readonly read: (name: string) => Promise<string>
  /** Create or replace. */
  readonly write: (name: string, contents: string) => Promise<void>
  readonly remove: (name: string) => Promise<void>
}

export interface LogFileSinkStats {
  /** Lines that never reached a file (memory bound hit, or a segment that could not be written before it rolled). */
  readonly droppedLines: number
  readonly writeFailures: number
}

export interface LogFileSinkOptions {
  readonly store: LogFileStore
  /** ms epoch of this launch — the segment name prefix. */
  readonly launchAt: number
  readonly segmentMaxBytes?: number
  readonly totalMaxBytes?: number
  /** How long a line may wait in memory before it is written. */
  readonly flushDelayMs?: number
  /** Called for the FIRST failed write only — the sink must not log per failure into itself. */
  readonly onFailure?: (error: unknown) => void
}

export interface LogFileSink extends LogSink {
  /** Every segment on disk, oldest first, as one text. Flushes first. */
  readonly readAll: () => Promise<string>
  /** Remove every segment and forget what is waiting to be written. Later lines start a fresh file. */
  readonly clear: () => Promise<void>
  readonly stats: () => LogFileSinkStats
}

export const LOG_SEGMENT_MAX_BYTES = 256 * 1024
export const LOG_TOTAL_MAX_BYTES = 4 * 1024 * 1024
const LOG_FLUSH_DELAY_MS = 3000
const LOG_LINE_MAX_BYTES = 16 * 1024

const SEGMENT_NAME = /^dominevo-\d{13}-\d{4}\.log$/

/** Whether a file in the directory is one of the sink's segments. */
export function isLogSegmentName(name: string): boolean {
  return SEGMENT_NAME.test(name)
}

function segmentName(launchAt: number, index: number): string {
  return `dominevo-${String(Math.floor(launchAt)).padStart(13, '0')}-${String(index).padStart(4, '0')}.log`
}

/** One entry as a line that fits `maxBytes`, newline included. */
function toBoundedLine(entry: LogEntry, maxBytes: number): string {
  const line = logEntryToLine(entry, true)
  const room = Math.max(maxBytes - 1, 1)
  if (utf8Length(line) <= room) return `${line}\n`
  const byChars = line.slice(0, room)
  // A character is at most three bytes; a third of the room always fits.
  return `${utf8Length(byChars) <= room ? byChars : line.slice(0, Math.floor(room / 3))}\n`
}

interface PendingLine {
  readonly text: string
  readonly bytes: number
}

export function createLogFileSink(options: LogFileSinkOptions): LogFileSink {
  const { store, launchAt, onFailure } = options
  const segmentMax = options.segmentMaxBytes ?? LOG_SEGMENT_MAX_BYTES
  const totalMax = options.totalMaxBytes ?? LOG_TOTAL_MAX_BYTES
  const flushDelay = options.flushDelayMs ?? LOG_FLUSH_DELAY_MS
  const lineMax = Math.min(LOG_LINE_MAX_BYTES, segmentMax)
  const pendingMax = segmentMax * 2

  let pending: PendingLine[] = []
  let pendingBytes = 0
  let segmentIndex = 0
  let open = ''
  let openBytes = 0
  let dirty = false
  let pruned = false
  let droppedLines = 0
  let writeFailures = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let chain: Promise<void> = Promise.resolve()

  const persistOpen = async (): Promise<boolean> => {
    if (!dirty) return true
    try {
      await store.write(segmentName(launchAt, segmentIndex), open)
      dirty = false
      return true
    } catch (error: unknown) {
      writeFailures += 1
      if (writeFailures === 1) onFailure?.(error)
      return false
    }
  }

  /** Remove the oldest closed segments until they, plus one full open segment, fit the total. */
  const prune = async (): Promise<void> => {
    const current = segmentName(launchAt, segmentIndex)
    const closed = (await store.list()).filter((name) => isLogSegmentName(name) && name !== current).sort()
    let budget = totalMax - segmentMax
    let keeping = true
    for (const name of [...closed].reverse()) {
      if (keeping) {
        budget -= (await store.size(name)) ?? segmentMax
        if (budget >= 0) continue
        keeping = false
      }
      await store.remove(name)
    }
    pruned = true
  }

  const pruneQuietly = async (): Promise<void> => {
    try {
      await prune()
    } catch {
      // Retried after the next write: `pruned` is still false.
    }
  }

  /** Close the open segment and start the next. A segment that could not be written is lost, and counted. */
  const roll = async (): Promise<void> => {
    if (!(await persistOpen())) droppedLines += open.split('\n').length - 1
    segmentIndex += 1
    open = ''
    openBytes = 0
    dirty = false
    pruned = false
    await pruneQuietly()
  }

  const drain = async (): Promise<void> => {
    const lines = pending
    pending = []
    pendingBytes = 0
    for (const line of lines) {
      if (openBytes > 0 && openBytes + line.bytes > segmentMax) await roll()
      open += line.text
      openBytes += line.bytes
      dirty = true
    }
    const written = await persistOpen()
    if (written && !pruned) await pruneQuietly()
  }

  const flush = (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    chain = chain.then(drain).catch(() => undefined)
    return chain
  }

  const write = (entry: LogEntry): void => {
    const text = toBoundedLine(entry, lineMax)
    pending.push({ text, bytes: utf8Length(text) })
    pendingBytes += pending[pending.length - 1]?.bytes ?? 0
    while (pendingBytes > pendingMax && pending.length > 1) {
      pendingBytes -= pending[0]?.bytes ?? 0
      pending = pending.slice(1)
      droppedLines += 1
    }
    timer ??= setTimeout(() => {
      timer = null
      void flush()
    }, flushDelay)
  }

  const readAll = async (): Promise<string> => {
    await flush()
    const names = (await store.list()).filter(isLogSegmentName).sort()
    const parts: string[] = []
    for (const name of names) {
      try {
        parts.push(await store.read(name))
      } catch {
        // One unreadable segment does not cost the others.
      }
    }
    return parts.join('')
  }

  /** Queued behind any flush in progress, so a write already under way cannot bring a removed file back. */
  const clear = (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    chain = chain
      .then(async () => {
        pending = []
        pendingBytes = 0
        open = ''
        openBytes = 0
        dirty = false
        for (const name of (await store.list()).filter(isLogSegmentName)) await store.remove(name)
      })
      .catch(() => undefined)
    return chain
  }

  return { write, flush, readAll, clear, stats: () => ({ droppedLines, writeFailures }) }
}
