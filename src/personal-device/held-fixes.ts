/**
 * Positions that arrived while the phone could not read its settings (planning#1317): nobody knows then whether they
 * are wanted, and a live one has no other copy. They wait here for the next `keepFixes` that can read them.
 *
 * In MEMORY only: when the OS ends the process before that, they are lost.
 */
import type { RawFix } from './fix.js'

/** Over this the oldest go first: where the phone was last matters most. */
export const MAX_HELD_FIXES = 200

interface HeldFix {
  readonly serverId: string
  /** `settingsEpoch` when it arrived: after a sign-out it is somebody else's. */
  readonly epoch: number
  readonly fix: RawFix
}

let held: readonly HeldFix[] = []

export function holdFixes(serverId: string, epoch: number, fixes: readonly RawFix[]): void {
  held = [...held, ...fixes.map((fix) => ({ serverId, epoch, fix }))].slice(-MAX_HELD_FIXES)
}

/** Hands over what waits for this hub and keeps none of it; what arrived under another epoch is dropped. */
export function takeHeldFixes(serverId: string, epoch: number): readonly RawFix[] {
  const own = held.filter((entry) => entry.serverId === serverId)
  held = held.filter((entry) => entry.serverId !== serverId)
  return own.filter((entry) => entry.epoch === epoch).map((entry) => entry.fix)
}
