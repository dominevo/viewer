/**
 * The one batch the system was asked to upload by itself (planning#1317), noted inside the trail document so the note
 * and the positions can never disagree. Pure; `trail-store.ts` keeps it on disk.
 *
 * The note is written BEFORE the system is asked, and names the batch by its keys: whatever comes back later, maybe to
 * another process, removes exactly those positions, and only under the id it was asked with. A note the system knows
 * nothing about is dropped (`gone`), and every position is still there.
 */
import { fixKey, type PersonalFix } from './fix.js'
import type { Trail, TrailBatch } from './trail.js'

export type TrailUpload =
  | { readonly state: 'outstanding'; readonly uploadId: string; readonly keys: readonly string[] }
  /** The hub said no to an upload. The same batch is not queued again: a report that hears its answer goes first. */
  | { readonly state: 'refused' }

/** `gone`: it ended without a word of the hub, was cancelled, or the system does not know it. */
export type UploadEnd = 'accepted' | 'refused' | 'gone'

/** Changes nothing while another one is outstanding: look at `upload` for whose it is. */
export function uploadBegun(trail: Trail, uploadId: string, batch: TrailBatch): Trail {
  return trail.upload === null ? { ...trail, upload: { state: 'outstanding', uploadId, keys: batch.fixes.map(fixKey) } } : trail
}

export function uploadEnded(trail: Trail, uploadId: string, end: UploadEnd): Trail {
  const { upload } = trail
  if (upload?.state !== 'outstanding' || upload.uploadId !== uploadId) return trail
  if (end !== 'accepted') return { ...trail, upload: end === 'refused' ? { state: 'refused' } : null }
  const taken = new Set(upload.keys)
  return { ...trail, fixes: trail.fixes.filter((fix: PersonalFix) => !taken.has(fixKey(fix))), upload: null }
}

/** Not while a malformed position is looked for (`limit`): that needs the answer to each report. */
export function mayHandOver(trail: Trail): boolean {
  return trail.fixes.length > 0 && trail.limit === null && trail.upload === null
}

export function parseUpload(raw: unknown): TrailUpload | null {
  if (typeof raw !== 'object' || raw === null) return null
  const state: unknown = Reflect.get(raw, 'state')
  if (state === 'refused') return { state }
  const uploadId: unknown = Reflect.get(raw, 'uploadId')
  const keys: unknown = Reflect.get(raw, 'keys')
  if (state !== 'outstanding' || typeof uploadId !== 'string' || uploadId === '' || !Array.isArray(keys)) return null
  return { state, uploadId, keys: keys.filter((key: unknown): key is string => typeof key === 'string') }
}
