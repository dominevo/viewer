// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * The assistant's consent at a change of person (planning#1665): whom somebody agreed to send his messages and photos to
 * goes when another person signs in on that hub, and everybody's goes when the hub is removed. A sign-out touches none:
 * the same person coming back is not asked again. No step here throws or holds a sign-in: one that takes longer than
 * `CONSENT_WAIT_MS` goes on by itself.
 *
 * What could not be deleted is tried again: for a hub that is still here at its next start or sign-in, for a removed one
 * at every start, where a record of a hub nobody has saved is one that was left behind.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { userIdOf } from '../auth/session-token.js'
import { log } from '../lib/logger.js'
import { createAssistantConsentStore } from '../store/assistant-consent-store.js'
import { assistantPerson } from '../store/assistant-settings.js'
import { asyncKvStore } from './kv-async-storage.js'

/** THE one of this shell: what is deleted here is dropped from the assistant's memory too. */
export const assistantConsentStore = createAssistantConsentStore({ ...asyncKvStore, getAllKeys: () => AsyncStorage.getAllKeys() })

/** How long a sign-in or a removal waits for the storage. */
export const CONSENT_WAIT_MS = 2_000

/** How the key of everybody on that hub begins. */
const hubPrefix = (serverId: string): string => assistantPerson({ serverId, userId: '' })

async function forget(what: string, gone: (person: string) => boolean): Promise<void> {
  const work = assistantConsentStore.forget(gone).catch((err: unknown) => {
    log.warn('server-store', 'Could not settle the consent of the assistant', { what, message: err instanceof Error ? err.message : String(err) })
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const bound = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, CONSENT_WAIT_MS)
  })
  await Promise.race([work, bound])
  clearTimeout(timer)
}

/** `token` is signed in to the hub: only his consent stays. A token that names nobody proves nobody else's either. */
export async function keepConsentOfPerson(serverId: string, token: string): Promise<void> {
  const userId = userIdOf(token)
  if (userId === null) return
  const his = assistantPerson({ serverId, userId })
  await forget('consent of who left', (person) => person.startsWith(hubPrefix(serverId)) && person !== his)
}

/** The hub is removed: the consent of everybody who used it here goes. */
export async function forgetHubConsent(serverId: string): Promise<void> {
  await forget('consent on a removed hub', (person) => person.startsWith(hubPrefix(serverId)))
}

/** At a start: the records of hubs that are not saved any more. With none saved nothing says that the list was read. */
export async function retryHubConsent(savedIds: readonly string[]): Promise<void> {
  if (savedIds.length === 0) return
  const saved = savedIds.map(hubPrefix)
  await forget('consent left behind', (person) => !saved.some((prefix) => person.startsWith(prefix)))
}
