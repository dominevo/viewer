/**
 * present-after-dismiss — hand a file to the OS share sheet only once the
 * surface that asked for it is gone.
 *
 * On iOS the share sheet is a view controller presented from the topmost
 * controller. Asked from inside an RN `Modal` (the Activity popover, the shell
 * sheet), it is presented ON the modal's controller; closing the modal while
 * it is still presenting or being presented onto — which is exactly what the
 * operator does after pressing Share on a finished export, the download taking
 * seconds — loses the modal's dismissal and leaves its transparent controller
 * on top of the app: every touch lands on it, the screen looks alive and
 * answers to nothing (planning#1337). So the surface is dismissed FIRST, given
 * the time its dismissal takes, and only then is the sheet presented from the
 * root.
 */

/** How long an iOS modal needs to finish dismissing before another controller may be presented. */
export const MODAL_DISMISS_SETTLE_MS = 450

export interface PresentAfterDismissDeps {
  /** Close the surface (a no-op when none is open). */
  readonly dismiss: () => void
  /** Whether the app has a native modal controller to wait out (not the web). */
  readonly native: boolean
  readonly wait: (ms: number) => Promise<void>
}

/** Dismiss, wait out the dismissal, then run `present`. Resolves to what `present` resolves to. */
export async function presentAfterDismiss<T>(
  present: () => Promise<T>,
  deps: PresentAfterDismissDeps,
): Promise<T> {
  if (!deps.native) return present()
  deps.dismiss()
  await deps.wait(MODAL_DISMISS_SETTLE_MS)
  return present()
}

export function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * How much of a modal's dismissal is still to run, given when the last one
 * closed. Zero when none closed or it has had its time. A dialog that opens
 * while the previous one is still animating out is presented onto a
 * controller that is being dismissed — the same lost-dismissal defect the
 * share sheet had, here between two dialogs of one queue (a confirm whose
 * handler raises a notice as soon as a fast write returns).
 */
export function remainingDismissMs(closedAtMs: number | null, nowMs: number): number {
  if (closedAtMs === null) return 0
  return Math.min(MODAL_DISMISS_SETTLE_MS, Math.max(0, closedAtMs + MODAL_DISMISS_SETTLE_MS - nowMs))
}
