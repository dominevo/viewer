/**
 * The upload by iOS as the reports and a sign-out use it (planning#1317): one call at a time, each bounded.
 *
 * A cancel waits for a start that is under way and then ends it; a start that waits for a cancel asks once more
 * whether it is still wanted. So an upload can never begin after the cancel that was meant for it.
 */
import { withQueryDeadline } from '../data/query-deadline.js'
import { loadTrailUpload, type TrailUploadEntry, type TrailUploadNative } from './trail-upload-native.js'

/** iOS takes up to 3 s to give an upload back. */
const CALL_LIMIT_MS = 5_000

export type TrailUploadRequest = Parameters<TrailUploadNative['startUpload']>[0]

export interface TrailUploads {
  /** false = this phone cannot do it: Android, or an app from before it. */
  available(): boolean
  /** The one upload there is. Rejects while the phone cannot say, which is not "none". */
  read(): Promise<TrailUploadEntry | null>
  /** `wanted` is asked right before iOS is. false = nothing was begun. */
  start(request: TrailUploadRequest, wanted: () => boolean): Promise<boolean>
  /** Ends the upload for this hub, finished or not; resolves when nothing is left of it. */
  cancel(serverId: string): Promise<void>
}

export function createTrailUploads(load: () => TrailUploadNative | null): TrailUploads {
  let turns: Promise<unknown> = Promise.resolve()

  function inTurn<R>(what: string, run: () => Promise<R>): Promise<R> {
    const bounded = (): Promise<R> => withQueryDeadline(run(), `trailUpload.${what}`, CALL_LIMIT_MS)
    const next = turns.then(bounded, bounded)
    turns = next.catch(() => undefined)
    return next
  }

  return {
    available: () => load() !== null,
    read: () => inTurn('read', async () => (await load()?.readUpload()) ?? null),
    start: (request, wanted) =>
      inTurn('start', async () => {
        const native = load()
        return native !== null && wanted() ? native.startUpload(request) : false
      }),
    cancel: async (serverId) => {
      const native = load()
      if (native !== null) await inTurn('cancel', () => native.cancelUpload(serverId))
    },
  }
}

export const trailUploads: TrailUploads = createTrailUploads(loadTrailUpload)
