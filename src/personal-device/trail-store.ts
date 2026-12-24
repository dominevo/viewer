/**
 * The trail on disk, one per hub: positions taken for one hub are never sent to another (planning#1317).
 * `trail.ts` holds the rules; this binds them to a hub and to the registration the fixes were taken for. Fixes taken
 * for ANOTHER registration on the same hub (another person signed in) are deleted here, on the first use after it.
 */
import type { PersonalFix } from './fix.js'
import { createHubDocument } from './hub-document.js'
import { addFixes, batchAccepted, batchRefused, boundTrail, EMPTY_TRAIL, parseTrail, trailOf, type Trail, type TrailBatch } from './trail.js'

export const TRAIL_STORAGE_KEY = 'dominevo.v2.personal-device.trail'

/** The trail of one registration on one hub, as the reporter uses it. */
export interface TrailPort {
  read(): Promise<Trail>
  add(fixes: readonly PersonalFix[]): Promise<Trail>
  accepted(batch: TrailBatch): Promise<Trail>
  refused(batch: TrailBatch): Promise<Trail>
}

const document = createHubDocument<Trail>(TRAIL_STORAGE_KEY, parseTrail)

/** `onDropped`: how many fixes were deleted without being sent (over the bounds, or another registration's). */
export function trailFor(serverId: string, deviceId: number, onDropped: (count: number) => void): TrailPort {
  const change = async (next: (own: Trail) => Trail): Promise<Trail> => {
    let dropped = 0
    const written = await document.update(serverId, (stored) => {
      const own = trailOf(stored, deviceId)
      const changed = next(own)
      const bounded = boundTrail(changed, Date.now())
      dropped = (own === stored ? 0 : stored.fixes.length) + changed.fixes.length - bounded.fixes.length
      return bounded
    })
    if (dropped > 0) onDropped(dropped)
    return written
  }
  return {
    read: () => change((own) => own),
    add: (fixes) => change((own) => addFixes(own, fixes)),
    accepted: (batch) => change((own) => batchAccepted(own, batch)),
    refused: (batch) => change((own) => batchRefused(own, batch)),
  }
}

/** The operator switched the position off: what was not sent yet is not sent later either. */
export async function forgetTrail(serverId: string): Promise<void> {
  await document.update(serverId, (stored) => (stored.fixes.length === 0 ? stored : EMPTY_TRAIL))
}
