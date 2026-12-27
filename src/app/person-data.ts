/**
 * What one person leaves on this device outside the query cache, and its
 * removal when that person's session on a hub ends (planning#1558).
 *
 * Removed: what the hub answered to that person, or what the person made. Kept:
 * how THIS device is set up (theme, layouts, tiers, favourites, filter bars) and
 * what is already stored under the user's own id (kit storage, the assistant).
 */
import type { ServerConfig } from '../connection/server-store.js'
import { forgetAccountCopies, type ForgetExtent } from '../account/forget-account-copies.js'
import { useActivityStore } from '../activity/activity-instance.js'
import { forgetClipStills } from '../clips/clip-still-memory.js'
import { useRecentDevicesStore } from '../components/device-value-picker/recent-devices-store.js'
import { forgetAppList } from '../data/app-list-cache.js'
import { forgetCameraListCache } from '../data/camera-list-cache.js'
import { forgetCameraOrderBoot } from '../data/camera-order-boot.js'
import { browserStorage, clearSeededSession } from '../device-embed/seeded-session.js'
import { log } from '../lib/logger.js'
import { forgetWidgetAnswers } from '../notifications/registration/runtime.js'
import { useAppBuildsStore } from '../plugins/app-builds-store.js'
import { useNcRuleDraftStore } from '../store/nc-rule-draft-store.js'
import { useTrackFlagOverlayStore } from '../store/track-flag-overlay-store.js'
import { useWorkspaceStore } from '../store/workspace-store.js'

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

/** Drop what the person who was signed in to `server` left on disk and in the
 *  stores that mirror it. Other hubs are not touched. Answers whether his
 *  account copies went: the only part a next person's sync could send on. */
export async function forgetPersonData(server: PersonServer, extent: ForgetExtent): Promise<boolean> {
  const copiesGone = await attempt('account copies', () => forgetAccountCopies(server.id, extent))
  await attempt('activity', () => useActivityStore.getState().forget(server.id))
  // A person who only signed out keeps his registration, and the widgets that read with its credential.
  if (extent === 'everything') await attempt('widget credential and answers', () => forgetWidgetAnswers(server.id))
  forgetCameraOrderBoot(server.id)
  // Last: a screen still mounted may write it until its session is replaced.
  await attempt('camera list', () => forgetCameraListCache(server.serverUrl))
  await attempt('app list', () => forgetAppList(server.id))
  return copiesGone
}

/** Drop what is held in memory for whoever was in front of the app. */
export function forgetPersonMemory(): void {
  useNcRuleDraftStore.setState({ drafts: {} })
  useWorkspaceStore.getState().clear()
  useRecentDevicesStore.setState({ byField: {} })
  useTrackFlagOverlayStore.setState({ patches: {} })
  forgetClipStills()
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
