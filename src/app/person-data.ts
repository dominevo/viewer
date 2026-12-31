/**
 * What one person leaves on this device outside the query cache, and its
 * removal when that person's session on a hub ends (planning#1558).
 *
 * Removed: what the hub answered to that person, or what the person made. Kept:
 * how THIS device is set up (theme, layouts, tiers, favourites, filter bars) and
 * what is already stored under the user's own id (kit storage, the assistant).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { ServerConfig } from '../connection/server-store.js'
import { forgetAccountCopies, type ForgetExtent } from '../account/forget-account-copies.js'
import { useActivityStore } from '../activity/activity-instance.js'
import { forgetClipStills } from '../clips/clip-still-memory.js'
import { useRecentDevicesStore } from '../components/device-value-picker/recent-devices-store.js'
import { placeMemory } from '../apps/place-memory.js'
import { forgetAppList } from '../data/app-list-cache.js'
import { forgetCameraListCache } from '../data/camera-list-cache.js'
import { forgetCameraOrderBoot } from '../data/camera-order-boot.js'
import { browserStorage, clearSeededSession } from '../device-embed/seeded-session.js'
import { forgetFeeds } from '../device-page/feed-memory.js'
import { log } from '../lib/logger.js'
import {
  allowDoorbellCalls,
  forgetDoorbellCalls,
  forgetWidgetAnswers,
  settleSignedOutHubCalls,
  silenceDoorbellCalls,
  syncPushRegistration,
} from '../notifications/registration/runtime.js'
import { useAppBuildsStore } from '../plugins/app-builds-store.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { useNcRuleDraftStore } from '../store/nc-rule-draft-store.js'
import { useTrackFlagOverlayStore } from '../store/track-flag-overlay-store.js'
import { useWorkspaceStore } from '../store/workspace-store.js'
import { forgetLeaving, noteLeaving } from './signing-out.js'

/** The hub a person was signed in to, as his copies are keyed. */
export type PersonServer = Pick<ServerConfig, 'id' | 'serverUrl'>

/** A step that fails is logged and never holds a sign-out or a sign-in. Answers whether it was done. */
async function attempt(what: string, step: () => Promise<void>): Promise<boolean> {
  try {
    await step()
    return true
  } catch (err) {
    log.warn('server-store', 'Could not forget what the person left', {
      what,
      message: err instanceof Error ? err.message : String(err),
    })
    return false
  }
}

/** This phone stops ringing for that hub's doorbells. */
export async function forgetCalls(serverId: string): Promise<void> {
  await attempt('doorbell calls', () => forgetDoorbellCalls(serverId))
}

/** The part of `forgetCalls` that a certificate try can undo (`runtime.ts`). */
export async function silenceCalls(serverId: string): Promise<void> {
  await attempt('doorbell calls', () => silenceDoorbellCalls(serverId))
}

/** Somebody signed in to the hub: it rings again, whatever the registration does next. */
export async function allowCalls(serverId: string): Promise<void> {
  await attempt('note of a sign-out', () => forgetLeaving(serverId))
  await attempt('doorbell calls allowed', () => allowDoorbellCalls(serverId))
}

/**
 * Before a sign-out asks the network for anything: noted on the phone, and silent. `dropRegistration` false keeps an
 * Android registration until the sign-out has come through, for a hub that nothing would register again if it did not.
 */
export async function beginLeaving(serverId: string, dropRegistration: boolean): Promise<void> {
  await attempt('note of a sign-out', () => noteLeaving(serverId))
  await (dropRegistration ? forgetCalls(serverId) : silenceCalls(serverId))
}

/** The sign-out is over. True: somebody is still signed in, it did not come through, and the hub rings again. */
export async function endLeaving(
  store: { getToken(serverId: string): Promise<string | null> },
  serverId: string,
): Promise<boolean> {
  let stayed = false
  await attempt('session after a sign-out', async () => {
    stayed = (await store.getToken(serverId)) !== null
  })
  if (!stayed) {
    await attempt('note of a sign-out', () => forgetLeaving(serverId))
    return false
  }
  await allowCalls(serverId)
  // An Android registration that was dropped is made again; not waited for.
  void attempt('registration after a sign-out that did not come through', async () => void (await syncPushRegistration(true)))
  return true
}

/** At app start: every saved server with nobody signed in stops ringing, if its calls were on. */
export async function settleSignedOutCalls(store: {
  getServers(): Promise<readonly { readonly id: string }[]>
  getToken(serverId: string): Promise<string | null>
}): Promise<void> {
  await attempt('doorbell calls of signed-out servers', async () => {
    for (const { id } of await store.getServers()) {
      // One server's failure leaves the others to be settled.
      await attempt('doorbell calls of a signed-out server', async () => {
        if ((await store.getToken(id)) === null) await settleSignedOutHubCalls(id)
      })
    }
  })
}

/** Set while the widgets still hold what somebody who left the hub could read. */
const WIDGETS_LEFT_STORAGE_KEY = 'dominevo.v2.widgets-left'

/**
 * The widgets' credential and answers. What could not be deleted is noted, and `retryWidgetAnswers` tries again. A note
 * of its own and not the person's (`person-handover.ts`): that one would hold back, and then drop, the settings of
 * whoever is signed in by now, whose copies are not mixed with anybody's.
 */
async function forgetWidgets(serverId: string): Promise<void> {
  const key = scopedStorageKey(WIDGETS_LEFT_STORAGE_KEY, serverId)
  const gone = await attempt('widget credential and answers', () => forgetWidgetAnswers(serverId))
  await attempt('note of the widgets', () => (gone ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, '1')))
}

/** Deletes what an earlier `forgetPersonData` could not take from the widgets of this hub; nothing when it took it all. */
export async function retryWidgetAnswers(serverId: string): Promise<void> {
  await attempt('widgets left behind', async () => {
    const left = await AsyncStorage.getItem(scopedStorageKey(WIDGETS_LEFT_STORAGE_KEY, serverId))
    if (left !== null) await forgetWidgets(serverId)
  })
}

/** Drop what the person who was signed in to `server` left on disk and in the
 *  stores that mirror it. Other hubs are not touched. Answers whether his
 *  account copies went: the only part a next person's sync could send on. */
export async function forgetPersonData(server: PersonServer, extent: ForgetExtent): Promise<boolean> {
  const copiesGone = await attempt('account copies', () => forgetAccountCopies(server.id, extent))
  await attempt('activity', () => useActivityStore.getState().forget(server.id))
  // A person who only signed out keeps his registration, and the widgets that read with its credential.
  if (extent === 'everything') await forgetWidgets(server.id)
  // An Android phone stops ringing for him on a sign-out too.
  await forgetCalls(server.id)
  forgetCameraOrderBoot(server.id)
  // Last: a screen still mounted may write it until its session is replaced.
  await attempt('camera list', () => forgetCameraListCache(server.serverUrl))
  await attempt('app list', () => forgetAppList(server.id))
  await attempt('places in the apps', () => placeMemory.forget(server.id))
  return copiesGone
}

/** Drop what is held in memory for whoever was in front of the app. */
export function forgetPersonMemory(): void {
  useNcRuleDraftStore.setState({ drafts: {} })
  useWorkspaceStore.getState().clear()
  useRecentDevicesStore.setState({ byField: {} })
  useTrackFlagOverlayStore.setState({ patches: {} })
  forgetClipStills()
  forgetFeeds()
  // Which apps have an update ready names apps the next person may not be offered.
  useAppBuildsStore.getState().reset()
  // The framed device card's session is only seeded when none is there, so one
  // left behind would open the next person's frames as the previous person.
  try {
    const storage = browserStorage()
    if (storage !== null) clearSeededSession(storage)
  } catch {
    // Storage blocked: nothing was seeded.
  }
}
