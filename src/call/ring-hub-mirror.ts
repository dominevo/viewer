/**
 * Keeps the native copy of the hub on screen and of whether somebody is signed in to it (planning#1756): native says
 * that an answered call failed only for that hub. The app only; a binary without it keeps nothing. A hub that shares its
 * key slot with another one is not named: its rings cannot be told from the other's.
 */
import { log } from '../lib/logger.js'

/** One after the other: the last word is the one kept. */
let queue: Promise<void> = Promise.resolve()

export function tellRingHubOnScreen(isSignedIn: boolean, serverId: string | null): Promise<void> {
  queue = queue
    .then(async () => {
      const kit = await import('dominevo-push-kit')
      if (!kit.isRingAvailable) return
      const { ringNoticeHub } = await import('../notifications/registration/runtime.js')
      const signedInTo = isSignedIn ? serverId : null
      // Undefined: nobody is named, so no notice is posted for any ring.
      const hubKey = signedInTo === null ? undefined : await ringNoticeHub(signedInTo)
      await kit.setRingHubOnScreen(hubKey !== undefined, hubKey ?? null)
    })
    .catch((e: unknown) => log.warn('ring', 'the hub on screen could not be kept for a ring', { error: e instanceof Error ? e.message : String(e) }))
  return queue
}
