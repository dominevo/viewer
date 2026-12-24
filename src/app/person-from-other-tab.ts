/**
 * Web: somebody else signed in to this hub from ANOTHER tab (planning#1558).
 *
 * The tabs share one storage, and the tab that signed him in has cleared the
 * previous person's copies from it: what is stored now is the new person's,
 * unsent edits included. All that is left of the previous one is what THIS tab
 * holds in memory, so the page starts again and reads the new person's copies.
 */
import { useAccountSyncStore } from '../account/account-sync-store.js'
import { forgetCameraListCache } from '../data/camera-list-cache.js'
import { log } from '../lib/logger.js'
import { reloadPage } from '../lib/reload-page.js'
import { forgetPersonMemory, type PersonServer } from './person-data.js'
import { readPersonLeft } from './person-handover.js'

/** How long the other tab may take to clear; one that died half way is finished at the next boot. */
const SETTLE_WAIT_MS = 2_000
const SETTLE_POLL_MS = 50

/** Resolves once the other tab has cleared the previous person's copies (his note is gone). */
async function otherTabSettled(serverId: string): Promise<void> {
  for (let waited = 0; waited < SETTLE_WAIT_MS; waited += SETTLE_POLL_MS) {
    if ((await readPersonLeft(serverId)) === null) return
    await new Promise<void>((resolve) => {
      setTimeout(resolve, SETTLE_POLL_MS)
    })
  }
}

/** `leaving` = what else goes when it is not the same person who went on in the other tab. */
export async function startAgainForOtherTabsPerson(server: PersonServer, leaving?: () => Promise<void>): Promise<void> {
  // Stopped, never flushed: a push writes this tab's bookkeeping over the new person's.
  useAccountSyncStore.getState().sync?.stop()
  await leaving?.()
  await otherTabSettled(server.id)
  // Only a cache, but either tab may have written it last: never opened as the new person's.
  await forgetCameraListCache(server.serverUrl).catch((err: unknown) => {
    log.warn('server-store', 'Could not forget the camera list', { message: err instanceof Error ? err.message : String(err) })
  })
  // The session seeded for the framed device card is stored: it outlives a reload.
  forgetPersonMemory()
  reloadPage()
}
