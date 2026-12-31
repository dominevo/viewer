// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * From one person to the next on the same hub (planning#1558): whose data this
 * device still holds, written down until the next sign-in tells who it is.
 *
 * The note is written BEFORE the token that proves the owner is dropped or
 * replaced, and removed AFTER his data is. That order is what makes it safe:
 *
 *  - a session the HUB ended keeps its person's unsent edits and activity marks
 *    for him, and only somebody else's sign-in clears them;
 *  - an app killed between storing the next person's token and clearing the
 *    previous one's copies finds the note at the next launch and finishes.
 *
 * The same person means PROVEN the same: both sides name one user. No step here
 * throws: a storage that fails must not hold a sign-out, a sign-in or the boot.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { isOtherTokenUser, isSameTokenUser, userIdOf } from '../auth/session-token.js'
import type { ServerStore } from '../connection/server-store.js'
import { deviceCertDeps } from '../device-cert/deps.js'
import { setAutoLogin } from '../device-cert/device-session.js'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { forgetCalls, forgetPersonData, retryWidgetAnswers, type PersonServer } from './person-data.js'
import { keepConsentOfPerson } from './person-consent.js'
import { keepFilesOfPerson } from './person-files.js'
import { forgetPersonalDevice } from './personal-device-handover.js'
import { forgetLeaving, readLeaving } from './signing-out.js'

export const PERSON_LEFT_STORAGE_KEY = 'dominevo.v2.person-left'

/** The person whose data is still here; `userId: null` = his token named nobody. */
export interface PersonLeft {
  readonly userId: string | null
}

/** Who a sign-in is, next to the person whose data is here. `unknown` = nothing proves either. */
export type Arrival = 'same' | 'other' | 'unknown'

const keyOf = (serverId: string): string => scopedStorageKey(PERSON_LEFT_STORAGE_KEY, serverId)

function warn(what: string, err: unknown): void {
  log.warn('server-store', what, { message: err instanceof Error ? err.message : String(err) })
}

function parseNote(raw: string): PersonLeft {
  try {
    const parsed: unknown = JSON.parse(raw)
    const userId: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'userId') : null
    return { userId: typeof userId === 'string' ? userId : null }
  } catch {
    // Unreadable: somebody left, and nobody knows who.
    return { userId: null }
  }
}

/** `null` = nobody left anything unsettled. */
export async function readPersonLeft(serverId: string): Promise<PersonLeft | null> {
  try {
    const raw = await AsyncStorage.getItem(keyOf(serverId))
    return raw === null ? null : parseNote(raw)
  } catch (err) {
    warn('Could not read who left', err)
    return null
  }
}

async function writeNote(serverId: string, left: PersonLeft): Promise<void> {
  await AsyncStorage.setItem(keyOf(serverId), JSON.stringify(left)).catch((err: unknown) =>
    warn('Could not note who left', err),
  )
}

/** Answers whether the note is gone. */
async function dropNote(serverId: string): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(keyOf(serverId))
    return true
  } catch (err) {
    warn('Could not settle who left', err)
    return false
  }
}

/** The session behind `token` is about to go. A note already there names whose
 *  data this still is, and stays. */
export async function notePersonLeaving(serverId: string, token: string | null): Promise<void> {
  if ((await readPersonLeft(serverId)) !== null) return
  await writeNote(serverId, { userId: token === null ? null : userIdOf(token) })
}

/** `held` = the token stored for the hub now, which speaks when nobody left a note. */
export async function arrivalOf(serverId: string, held: string | null, token: string): Promise<Arrival> {
  const left = await readPersonLeft(serverId)
  if (left !== null) return left.userId !== null && left.userId === userIdOf(token) ? 'same' : 'other'
  if (isSameTokenUser(held, token)) return 'same'
  return isOtherTokenUser(held, token) ? 'other' : 'unknown'
}

/**
 * Drop everything the hub's person left, and the note. `next` is the session signed in there now, `null` when there is
 * none: the files of the apps and the assistant's consent carry their person's name, so they wait until somebody else
 * has come.
 *
 * Account copies that could not go leave a note that names NOBODY: from here on
 * they mix with those of whoever signs in, so they are no longer the person's
 * who left either. The next start, session end or sign-in clears again, whoever
 * it is. That also drops the local copies of the one signed in by then: his
 * synced settings come back from the hub, edits not sent yet do not.
 */
export async function forgetPerson(server: PersonServer, next: string | null): Promise<void> {
  if (next !== null) {
    await keepFilesOfPerson(server.id, next)
    await keepConsentOfPerson(server.id, next)
  }
  const settled = (await forgetPersonData(server, 'everything')) && (await dropNote(server.id))
  if (!settled) await writeNote(server.id, { userId: null })
}

/** Does the hub still hold copies that are not proven to be this session's
 *  person's? They must not be synced with his account. */
export async function holdsUnsettledCopies(serverId: string, token: string): Promise<boolean> {
  return (await arrivalOf(serverId, null, token)) === 'other'
}

/**
 * `token` is the session now signed in to `server`: his own data stays, anybody
 * else's goes. Answers whether it is another person than the one who left. What the
 * widgets could not be made to forget earlier is tried again, whoever it is, and so are the files of the apps and the
 * assistant's consent.
 */
export async function settlePerson(server: PersonServer, token: string): Promise<boolean> {
  const left = await readPersonLeft(server.id)
  if (left === null || (await arrivalOf(server.id, null, token)) === 'same') {
    if (left !== null) await dropNote(server.id)
    await retryWidgetAnswers(server.id)
    await keepFilesOfPerson(server.id, token)
    await keepConsentOfPerson(server.id, token)
    return false
  }
  await forgetPerson(server, token)
  return true
}

/** `settlePerson` for a session that was not signed in here just now (a start, a switch). The phone first: once the
 *  note is gone nothing says any more that the positions are somebody else's. */
export async function settleArrival(server: PersonServer, token: string): Promise<void> {
  if (await holdsUnsettledCopies(server.id, token)) await forgetPersonalDevice(server.id)
  await settlePerson(server, token)
}

const namesNobody = async (serverId: string): Promise<boolean> => (await readPersonLeft(serverId))?.userId === null

/** The note naming nobody goes last, and only once the phone holds nothing of his:
 *  otherwise it stays as it is, and the next start tries again. */
async function forgetNobody(server: PersonServer, phoneCleared: boolean): Promise<void> {
  if (phoneCleared) await forgetPerson(server, null)
  else await forgetPersonData(server, 'everything')
}

/**
 * Nobody is signed in any more: the phone stops ringing for this hub, whoever it was (a person the hub ended keeps the
 * rest), and what cannot be told to be anyone's goes now, positions included.
 */
export async function settleNobody(server: PersonServer): Promise<void> {
  await forgetCalls(server.id)
  if (await namesNobody(server.id)) await forgetNobody(server, await forgetPersonalDevice(server.id))
}

/**
 * The person signed out himself: what the hub holds too goes at once. What
 * exists nowhere else waits, under his name, for him or for the next person.
 */
export async function personSignedOut(server: PersonServer): Promise<void> {
  const phoneCleared = await forgetPersonalDevice(server.id)
  await forgetPersonData(server, 'synced')
  if (await namesNobody(server.id)) await forgetNobody(server, phoneCleared)
}

/**
 * At app start, before any certificate: a sign-out the app died during is finished on this phone, as the person asked.
 */
export async function finishSignOuts(store: ServerStore): Promise<void> {
  for (const serverId of await readLeaving()) {
    try {
      const server = (await store.getServers()).find((s) => s.id === serverId)
      const token = await store.getToken(serverId)
      if (server !== undefined && token !== null) {
        // A sign-out sticks: the certificate does not open it again.
        await setAutoLogin(deviceCertDeps, serverId, false)
        await notePersonLeaving(serverId, token)
        await store.clearToken(serverId, 'sign-out')
        await personSignedOut(server)
      }
      await forgetLeaving(serverId)
    } catch (err) {
      log.warn('server-store', 'A sign-out could not be finished', { message: err instanceof Error ? err.message : String(err) })
    }
  }
}
