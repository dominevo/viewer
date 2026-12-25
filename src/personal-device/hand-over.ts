/**
 * Handing one batch of the trail to iOS, and learning later what became of it (planning#1317).
 *
 * The order keeps every position safe whenever the app is ended: the note is on disk before iOS is asked, and what the
 * hub answered is applied to the trail before iOS's own record of it is deleted. A position leaves the trail only when
 * the hub's own "accepted" came for the upload that carried it.
 */
import { readTrpcAnswer, trpcUrl } from '../auth/hub-auth-wire.js'
import { buildFixReport } from './build-report.js'
import { judge, type UploadTarget } from './direct-report.js'
import { mayHandOver, type UploadEnd } from './outstanding-upload.js'
import type { ReporterLog } from './reporter.js'
import { nextBatch } from './trail.js'
import type { UploadTrailPort } from './trail-store.js'
import type { TrailUploadEntry } from './trail-upload-native.js'
import type { TrailUploads } from './trail-upload.js'

interface UploadDeps {
  readonly serverId: string
  readonly trail: UploadTrailPort
  readonly uploads: TrailUploads
  readonly log: ReporterLog
}

export interface HandOverDeps extends UploadDeps {
  readonly deviceId: number
  readonly installationId: () => Promise<string>
  /** Where to and with which session; null = there is no way now. */
  readonly target: () => Promise<UploadTarget | null>
  /** The person has not left meanwhile. */
  readonly wanted: () => boolean
  readonly now: () => number
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function newUploadId(now: number): string {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** Hand the oldest batch over. How many positions it carries; null = nothing was handed over, and nothing is noted. */
export async function handOver(deps: HandOverDeps): Promise<number | null> {
  const { trail, uploads, log } = deps
  if (!uploads.available() || !mayHandOver(await trail.read())) return null
  const target = await deps.target()
  if (target === null) {
    log.info('positions not handed to the system: no address or session for it')
    return null
  }
  const installationId = await deps.installationId()
  const batch = nextBatch(await trail.read())
  const uploadId = newUploadId(deps.now())
  const { upload } = await trail.uploadBegun(uploadId, batch)
  if (upload?.state !== 'outstanding' || upload.uploadId !== uploadId) return null
  const body = JSON.stringify({ json: buildFixReport({ deviceId: deps.deviceId, installationId, at: deps.now(), locations: batch.fixes }) })
  const request = { uploadId, hubId: deps.serverId, url: trpcUrl(target.url, 'personalDeviceApp.report'), token: target.token, body, seconds: target.seconds }
  try {
    if (await uploads.start(request, deps.wanted)) {
      log.info('positions handed to the system', { fixes: batch.fixes.length, minutes: Math.round(target.seconds / 60) })
      return batch.fixes.length
    }
    log.info('the system did not take the positions')
  } catch (error: unknown) {
    log.warn('the positions could not be handed to the system', { error: errorText(error) })
    // It may have begun all the same.
    await uploads.cancel(deps.serverId).catch((failure: unknown) => log.warn('an upload could not be cancelled', { error: errorText(failure) }))
  }
  await trail.uploadEnded(uploadId, 'gone')
  return null
}

/** Any "no" of the hub to this very request: sent again unchanged it would get the same. */
async function endOf(entry: TrailUploadEntry): Promise<UploadEnd> {
  const { status } = entry
  if (status === undefined) return 'gone'
  const { result } = judge(await readTrpcAnswer(status, entry.answer ?? ''))
  if (result.ok) return result.value.accepted ? 'accepted' : 'gone'
  return (status >= 400 && status < 500) || result.reason === 'not-mine' ? 'refused' : 'gone'
}

export interface AcceptedUpload {
  /** Epoch ms the answer came. */
  readonly at: number
  readonly carried: number
  readonly left: number
  readonly longestWaitMs: number
}

/**
 * Apply what became of the last upload; to be called before anything is sent. What was accepted meanwhile, or null.
 * An upload still under way stays noted (`upload` in the trail). One for another hub is ended: there is room for one
 * only, and its positions are still in that hub's trail. Never rejects because of iOS.
 */
export async function settleUpload({ serverId, trail, uploads, log }: UploadDeps, now: number): Promise<AcceptedUpload | null> {
  if (!uploads.available()) return null
  let entry: TrailUploadEntry | null
  try {
    entry = await uploads.read()
  } catch (error: unknown) {
    log.info('what became of the last upload cannot be read now', { error: errorText(error) })
    return null
  }
  if (entry !== null && entry.hubId !== serverId) {
    await uploads.cancel(entry.hubId).catch((error: unknown) => log.warn('the upload for another hub could not be cancelled', { error: errorText(error) }))
  }
  const own = entry?.hubId === serverId ? entry : null
  const before = await trail.read()
  const noted = before.upload?.state === 'outstanding' ? before.upload.uploadId : null
  if (own !== null && own.uploadId === noted && own.state === 'queued') return null

  let accepted: AcceptedUpload | null = null
  if (noted !== null) {
    const answered = own !== null && own.uploadId === noted && own.state === 'finished' ? own : null
    const end = answered === null ? 'gone' : await endOf(answered)
    const after = await trail.uploadEnded(noted, end)
    log.info('an upload by the system ended', { end, status: answered?.status ?? null })
    if (end === 'accepted') {
      const at = Math.min(answered?.finishedAt ?? now, now)
      const kept = new Set(after.fixes)
      const gone = before.fixes.filter((fix) => !kept.has(fix))
      accepted = { at, carried: gone.length, left: after.fixes.length, longestWaitMs: gone[0] === undefined ? 0 : Math.max(0, at - gone[0].fixAt) }
    }
  }
  if (own !== null) await uploads.cancel(serverId).catch((error: unknown) => log.warn('an upload that ended could not be deleted', { error: errorText(error) }))
  return accepted
}

/**
 * Before the app sends the positions itself: end the upload and wait until it is over. When iOS does not answer, the
 * report goes all the same: the hub skips a position it already has and accepts the rest.
 */
export async function clearTheWay({ serverId, trail, uploads, log }: UploadDeps): Promise<void> {
  const { upload } = await trail.read()
  if (upload?.state !== 'outstanding') return
  try {
    await uploads.cancel(serverId)
  } catch (error: unknown) {
    log.warn('an upload could not be cancelled', { error: errorText(error) })
    return
  }
  await trail.uploadEnded(upload.uploadId, 'gone')
  log.info('the upload by the system was cancelled: the positions are sent directly')
}
