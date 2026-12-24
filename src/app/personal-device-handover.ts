// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * What this phone reports for a person (its registration and the positions not
 * sent yet, `personal-device/sign-out.ts`) goes with the person who leaves a hub
 * (planning#1558, planning#1317).
 *
 * Not part of `forgetPersonData`: that also runs where nobody is proven to have
 * left. A session the hub ended keeps the positions for the same person, and
 * only somebody else's arrival deletes them.
 */
import { log } from '../lib/logger.js'
import { clearPersonalDeviceForSignOut } from '../personal-device/sign-out.js'
import type { PersonServer } from './person-data.js'
import { holdsUnsettledCopies, settlePerson } from './person-handover.js'

/** The most a sign-out or a sign-in waits. Nothing old is sent or written from the call on, so going on is safe. */
const CLEAR_WAIT_MS = 2_000

/** Never throws, and never holds anybody up: what is left is deleted before the next read of this hub's settings. */
export async function forgetPersonalDevice(serverId: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), CLEAR_WAIT_MS)
  })
  try {
    const cleared = await Promise.race([clearPersonalDeviceForSignOut(serverId), waited])
    if (!cleared) log.warn('server-store', 'What the phone reported for the person is not all deleted yet: tried again', { serverId })
  } finally {
    clearTimeout(timer)
  }
}

/** `settlePerson` for a session that was not signed in here just now (a start, a switch). The phone first: once the
 *  note is gone nothing says any more that the positions are somebody else's. */
export async function settleArrival(server: PersonServer, token: string): Promise<void> {
  if (await holdsUnsettledCopies(server.id, token)) await forgetPersonalDevice(server.id)
  await settlePerson(server, token)
}
