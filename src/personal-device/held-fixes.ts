/**
 * Positions that arrived while the phone could not read its settings (planning#1317): nobody knows then whether they
 * are wanted, and a live one has no other copy. They wait here for the next `keepFixes` that can read them.
 *
 * In MEMORY only: when the OS ends the process before that, they are lost.
 */
import type { RawFix } from './fix.js'

/** Over this the oldest go first: where the phone was last matters most. */
export const MAX_HELD_FIXES = 200

/** Whom a position was taken for. */
export interface FixHolder {
  readonly serverId: string
  /** `settingsEpoch` when it arrived: after a sign-out it is somebody else's. */
  readonly epoch: number
  /** The registration; null = not known, because the settings could not be read (see `dropHeldFixes`). */
  readonly deviceId: number | null
}

interface HeldFix extends FixHolder {
  readonly fix: RawFix
}

let held: readonly HeldFix[] = []

export function holdFixes(holder: FixHolder, fixes: readonly RawFix[]): void {
  held = [...held, ...fixes.map((fix) => ({ ...holder, fix }))].slice(-MAX_HELD_FIXES)
}

/** Hands over what waits for this hub and keeps none of it; what was taken for somebody else is dropped. */
export function takeHeldFixes({ serverId, epoch, deviceId }: FixHolder): readonly RawFix[] {
  const own = held.filter((entry) => entry.serverId === serverId)
  dropHeldFixes(serverId)
  return own.filter((entry) => entry.epoch === epoch && (entry.deviceId === null || entry.deviceId === deviceId)).map((entry) => entry.fix)
}

/** This hub's registration changes: what waits was taken under the old one. */
export function dropHeldFixes(serverId: string): void {
  held = held.filter((entry) => entry.serverId !== serverId)
}
