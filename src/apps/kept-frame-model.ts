/**
 * kept-frame-model — which plugin frame the app host keeps mounted (hidden) while another app is on
 * screen (planning#1247, host API 9). Pure; `use-kept-frame.ts` runs it.
 *
 * The shell used to mount ONE plugin frame in one slot (`plugin-nav-memory.ts`, #915): switching app
 * unmounted it. A plugin that opts in (`useKitKeepFrame`, kit) keeps ONE frame alive instead: the
 * app it was just switched away from, if that app opted in. The slot holds one frame, so another
 * opted-in app taking it releases the previous one; the frame is also released after
 * `KEPT_FRAME_TTL_MS` hidden, on a memory warning, and when the server changes.
 */

/** How long a hidden frame is kept. */
export const KEPT_FRAME_TTL_MS = 10 * 60 * 1000

export interface KeptSlot {
  /** The app on screen at the last advance (`null` = the Viewer). */
  readonly prev: string | null
  /** The one hidden frame, by app id. */
  readonly kept: string | null
  /** Bumped when a kept frame is discarded as it comes back: the frame remounts (a fresh entry path). */
  readonly epoch: number
}

export const EMPTY_SLOT: KeptSlot = { prev: null, kept: null, epoch: 0 }

/**
 * The slot after the on-screen app changed to `active`. `optedIn` lists the apps that asked to be
 * kept. `freshEntry`: the app is being opened on a path of its own (a deep link), so a kept frame of
 * it is discarded rather than shown where it was.
 */
export function advanceSlot(slot: KeptSlot, active: string | null, optedIn: readonly string[], freshEntry: boolean): KeptSlot {
  if (slot.prev === active) return slot
  let kept = slot.kept
  let epoch = slot.epoch
  if (active !== null && active === kept) {
    if (freshEntry) epoch += 1
    kept = null
  }
  if (slot.prev !== null && optedIn.includes(slot.prev)) kept = slot.prev
  return { prev: active, kept, epoch }
}

/** Drop the hidden frame (timer, memory warning, server change, the app left the catalog). */
export function releaseSlot(slot: KeptSlot): KeptSlot {
  return slot.kept === null ? slot : { ...slot, kept: null }
}
