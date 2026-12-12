/** `LogView`, pure: level filter, text filter, and the follow-the-tail rule. Lines are in time order, oldest first. */
export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

export interface LogViewLine {
  readonly id: string
  /** ISO timestamp (or any text; only `HH:MM:SS` of an ISO one is shortened). */
  readonly time: string
  readonly level: LogLevel
  readonly message: string
  readonly scope?: string
}

const SEVERITY: Readonly<Record<LogLevel, number>> = { error: 0, warn: 1, info: 2, debug: 3 }

/** The `minLevel` threshold: `warn` shows warn and error; `debug` shows everything. */
export function levelPasses(level: LogLevel, minLevel: LogLevel): boolean {
  return SEVERITY[level] <= SEVERITY[minLevel]
}

export function filterLogLines(lines: readonly LogViewLine[], minLevel: LogLevel, query = ''): readonly LogViewLine[] {
  const q = query.trim().toLowerCase()
  return lines.filter(
    (l) => levelPasses(l.level, minLevel) && (q === '' || l.message.toLowerCase().includes(q) || (l.scope ?? '').toLowerCase().includes(q)),
  )
}

/** Distance from the end (px) under which the reader counts as "at the tail". */
export const TAIL_THRESHOLD = 24

export type FollowEvent =
  | { readonly type: 'toggle' }
  | { readonly type: 'scroll'; readonly distanceFromEnd: number }

/** Following is switched by the toggle, dropped when the reader scrolls away, resumed when they reach the end. */
export function nextFollow(following: boolean, event: FollowEvent): boolean {
  if (event.type === 'toggle') return !following
  return event.distanceFromEnd <= TAIL_THRESHOLD
}

export function distanceFromEnd(contentHeight: number, viewportHeight: number, offsetY: number): number {
  return Math.max(0, contentHeight - viewportHeight - offsetY)
}

/** `2026-12-13T10:20:30.123Z` → `10:20:30`; anything else as given. */
export function shortTime(time: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(time) ? time.slice(11, 19) : time
}
