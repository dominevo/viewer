/**
 * The trail on disk, one per hub: positions taken for one hub are never sent to another (planning#1317).
 * `trail.ts` holds the rules; this binds them to a hub and to the registration the fixes were taken for. Fixes taken
 * for ANOTHER registration on the same hub (another person signed in) are deleted here, on the first use after it.
 */
import type { PersonalFix } from './fix.js'
import { createHubDocument } from './hub-document.js'
import { uploadBegun, uploadEnded, type UploadEnd } from './outstanding-upload.js'
import { addFixes, batchAccepted, batchRefused, boundTrail, EMPTY_TRAIL, parseTrail, trailOf, type Trail, type TrailBatch } from './trail.js'

export const TRAIL_STORAGE_KEY = 'dominevo.v2.personal-device.trail'

/** The trail of one registration on one hub, as the reporter uses it. */
export interface TrailPort {
  read(): Promise<Trail>
  add(fixes: readonly PersonalFix[]): Promise<Trail>
  accepted(batch: TrailBatch): Promise<Trail>
  refused(batch: TrailBatch): Promise<Trail>
}

/** And as the upload by the system uses it (`outstanding-upload.ts`). */
export interface UploadTrailPort extends TrailPort {
  /** Notes that the system is about to be asked to upload `batch`; rejects when that is not on disk. */
  uploadBegun(uploadId: string, batch: TrailBatch): Promise<Trail>
  uploadEnded(uploadId: string, end: UploadEnd): Promise<Trail>
}

const document = createHubDocument<Trail>(TRAIL_STORAGE_KEY, parseTrail)

/** How often each hub's trail was forgotten in this process. */
const forgets = new Map<string, number>()

function forgetCount(serverId: string): number {
  return forgets.get(serverId) ?? 0
}

/**
 * `onDropped`: how many fixes were deleted without being sent (over the bounds, or another registration's).
 * A port made before the trail was forgotten changes nothing any more: a report in flight cannot bring it back.
 */
export function trailFor(serverId: string, deviceId: number, onDropped: (count: number) => void): UploadTrailPort {
  const madeAt = forgetCount(serverId)
  const change = async (next: (own: Trail) => Trail): Promise<Trail> => {
    if (forgetCount(serverId) !== madeAt) return trailOf(EMPTY_TRAIL, deviceId)
    let dropped = 0
    const written = await document.update(serverId, (stored) => {
      if (forgetCount(serverId) !== madeAt) return stored
      const own = trailOf(stored, deviceId)
      const changed = next(own)
      const bounded = boundTrail(changed, Date.now())
      dropped = (own === stored ? 0 : stored.fixes.length) + changed.fixes.length - bounded.fixes.length
      return bounded
    })
    if (forgetCount(serverId) !== madeAt) return trailOf(EMPTY_TRAIL, deviceId)
    if (dropped > 0) onDropped(dropped)
    return written
  }
  return {
    read: () => change((own) => own),
    add: (fixes) => change((own) => addFixes(own, fixes)),
    accepted: (batch) => change((own) => batchAccepted(own, batch)),
    refused: (batch) => change((own) => batchRefused(own, batch)),
    uploadBegun: (uploadId, batch) => change((own) => uploadBegun(own, uploadId, batch)),
    uploadEnded: (uploadId, end) => change((own) => uploadEnded(own, uploadId, end)),
  }
}

/** The position was switched off, or the person signed out: what was not sent yet is not sent later either. */
export function forgetTrail(serverId: string): Promise<void> {
  forgets.set(serverId, forgetCount(serverId) + 1)
  return document.clear(serverId, EMPTY_TRAIL)
}
