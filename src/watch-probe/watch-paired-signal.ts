/**
 * "The watch was just paired": the pairer says it, the favourites sync listens (planning#1451). The phone sends the
 * favourites of a hub right after pairing it, so the watch's page is not empty after an automatic re-pair. A plain
 * listener list: the two hooks share nothing else.
 */
const listeners = new Set<() => void>()

/** Subscribes `listener`; returns the unsubscribe. */
export function onWatchPaired(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** One call per successful pairing, never for a failed one. */
export function notifyWatchPaired(): void {
  for (const listener of [...listeners]) listener()
}
