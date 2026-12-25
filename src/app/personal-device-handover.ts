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

/** The most a sign-out or a sign-in waits. Nothing old is sent or written from the call on, so going on is safe. */
const CLEAR_WAIT_MS = 2_000

/**
 * The first step of leaving a hub, before the hub is told: a position report still on its way ends, and its answer is
 * not heard. The positions stay on the phone until {@link forgetPersonalDevice}: a sign-out that does not come through
 * leaves the person, and his trail, as they were.
 */
export function stopPositionReports(serverId: string): void {
  directReports.stop(serverId)
}

/** Answers whether all of it is gone. Never throws, and never holds anybody up: what is left is deleted before the
 *  next read of this hub's settings. */
export async function forgetPersonalDevice(serverId: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), CLEAR_WAIT_MS)
  })
  try {
    const cleared = await Promise.race([clearPersonalDeviceForSignOut(serverId), waited])
    if (!cleared) log.warn('server-store', 'What the phone reported for the person is not all deleted yet: tried again', { serverId })
    return cleared
  } finally {
    clearTimeout(timer)
  }
}
