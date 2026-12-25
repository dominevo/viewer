/**
 * The door to the upload by iOS and to the hold on the app (planning#1317). null on Android, on the web and on an iOS
 * binary from before them, and then reporting works as it did without: an update of the code alone can reach such a
 * binary, so the marker decides, and every function is looked for.
 */
import type { TrailUploadNative } from '../../modules/dominevo-significant-location/src/index.js'
import { loadSignificantLocation, type SignificantLocationModule } from './native.js'

export type { TrailUploadEntry, TrailUploadNative } from '../../modules/dominevo-significant-location/src/index.js'

export function trailUploadNativeOf(native: SignificantLocationModule | null): TrailUploadNative | null {
  if (native === null || (native.backgroundUploadVersion ?? 0) < 1) return null
  const { beginWork, endWork, releaseWake, startUpload, readUpload, cancelUpload } = native
  if (beginWork === undefined || endWork === undefined || releaseWake === undefined) return null
  if (startUpload === undefined || readUpload === undefined || cancelUpload === undefined) return null
  return {
    beginWork: () => beginWork.call(native),
    endWork: (id) => endWork.call(native, id),
    releaseWake: () => releaseWake.call(native),
    startUpload: (request) => startUpload.call(native, request),
    readUpload: () => readUpload.call(native),
    cancelUpload: (hubId) => cancelUpload.call(native, hubId),
    addListener: (event, listener) => native.addListener(event, listener),
  }
}

export const loadTrailUpload = (): TrailUploadNative | null => trailUploadNativeOf(loadSignificantLocation())
