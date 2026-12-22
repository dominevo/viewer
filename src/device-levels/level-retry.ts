/** How a failed Row-level read is tried again before the row falls back; a module of its own so a spec can shorten it. */
export const LEVEL_RETRY = {
  /** Bounded: after these the row falls back and the slower refetch interval keeps trying. */
  retry: 3,
  retryDelay: (attempt: number): number => Math.min(1000 * 2 ** attempt, 8000),
} as const
