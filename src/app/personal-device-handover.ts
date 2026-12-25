// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * What this phone reports for a person (its registration and the positions not
 * sent yet, `personal-device/sign-out.ts`) goes with the person who leaves a hub
 * (planning#1558, planning#1317).
 *
 * Not part of `forgetPersonData`: that also runs where nobody is proven to have
 * left. A session the hub ended keeps the positions for the same person, and
 * only somebody else's arrival deletes them. A session that named nobody has no
 * same person: its positions go when it ends (`settleNobody`).
 */
import { log } from '../lib/logger.js'
import { directReports } from '../personal-device/direct-hub.js'
import { clearPersonalDeviceForSignOut } from '../personal-device/sign-out.js'
import { trailUploads } from '../personal-device/trail-upload.js'

/** The most a sign-out or a sign-in waits. Nothing old is sent or written from the call on, so going on is safe. */
const CLEAR_WAIT_MS = 2_000

/** The answer of `work`, or `late` when it takes longer than {@link CLEAR_WAIT_MS}. */
async function withinWait<T>(work: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), CLEAR_WAIT_MS)
  })
  try {
    return await Promise.race([work, waited])
  } finally {
    clearTimeout(timer)
  }
}

async function cancelUpload(serverId: string): Promise<boolean> {
  try {
    await trailUploads.cancel(serverId)
    return true
  } catch {
    return false
  }
}

/**
 * The first step of leaving a hub, before the hub is told: a position report still on its way ends, and its answer is
 * not heard. The positions stay on the phone until {@link forgetPersonalDevice}: a sign-out that does not come through
 * leaves the person, and his trail, as they were.
 *
 * An upload iOS has would go on after the app: to be awaited before the hub is told. Never throws, and waits only so
 * long; what iOS did not give back by then is asked for again with the deletion.
 */
export async function stopPositionReports(serverId: string): Promise<void> {
  // At once, before anything is waited for.
  directReports.stop(serverId)
  if (!(await withinWait(cancelUpload(serverId), false))) log.warn('server-store', 'Positions the system is uploading could not be stopped yet')
}

/** Answers whether all of it is gone. Never throws, and never holds anybody up: what is left is deleted before the
 *  next read of this hub's settings. */
export async function forgetPersonalDevice(serverId: string): Promise<boolean> {
  const cleared = await withinWait(clearPersonalDeviceForSignOut(serverId), false)
  if (!cleared) log.warn('server-store', 'What the phone reported for the person is not all deleted yet: tried again', { serverId })
  return cleared
}
