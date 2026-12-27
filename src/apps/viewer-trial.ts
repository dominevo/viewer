/**
 * viewer-trial — the way out of a restored Viewer section that takes the whole app down (planning#1685). The launch is
 * counted (`place-memory.ts`), so later ones stop opening it; Retry on the crash page leaves it at once, because the
 * route is still that section and would only crash again. No imports: the root boundary uses it when anything may be broken.
 */
let leave: (() => void) | null = null

/** The Viewer was moved to a remembered section that has not held yet; `null` once it has. */
export function setViewerTrial(way: (() => void) | null): void {
  leave = way
}

/** Retry after a crash: off the section on trial, if there is one. */
export function leaveViewerTrial(): void {
  const way = leave
  leave = null
  way?.()
}
