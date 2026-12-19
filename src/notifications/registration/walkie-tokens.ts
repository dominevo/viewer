/**
 * What the phone holds for the walkie (planning#1305): the PushToTalk channel token and the watch's registration.
 * The watch shares its registration when it launches; it is kept here so a phone restart does not read "none" and
 * withdraw it at the hub.
 */
import type { WalkieWatchRegistration } from 'dominevo-push-kit'
import type { PushWalkieTokens } from './provider.js'

export const WALKIE_WATCH_STORAGE_KEY = 'dominevo.v2.walkie-watch-registration'

export interface WalkieTokenKit {
  readonly isWalkieAvailable: boolean
  readonly pushToTalkToken: () => Promise<string | null>
  readonly parseWalkieWatchRegistration: (body: unknown) => WalkieWatchRegistration | null
}

export interface WalkieTokenStorage {
  readonly removeItem: (key: string) => Promise<void>
  readonly getItem: (key: string) => Promise<string | null>
  readonly setItem: (key: string, value: string) => Promise<void>
}

/** Keeps a message from the watch when it is the walkie registration; anything else is ignored. */
export async function rememberWatchWalkie(kit: WalkieTokenKit, storage: WalkieTokenStorage, body: unknown): Promise<void> {
  const registration = kit.parseWalkieWatchRegistration(body)
  if (registration === null) return
  await storage.setItem(WALKIE_WATCH_STORAGE_KEY, JSON.stringify({ kind: 'walkie-watch', ...registration }))
}

/** The relay dropped the watch's token: the stored copy is stale, so a restart must not send it again. */
export async function forgetWatchWalkie(storage: Pick<WalkieTokenStorage, 'removeItem'>): Promise<void> {
  await storage.removeItem(WALKIE_WATCH_STORAGE_KEY)
}

async function storedWatch(kit: WalkieTokenKit, storage: WalkieTokenStorage): Promise<WalkieWatchRegistration | null> {
  const raw = await storage.getItem(WALKIE_WATCH_STORAGE_KEY)
  if (raw === null) return null
  try {
    // The stored copy is re-validated through the same parser: a damaged value is no registration.
    return kit.parseWalkieWatchRegistration(JSON.parse(raw))
  } catch {
    return null
  }
}

/** The tokens to hand the relay and the hub. `pttToken` is null once the channel is left; no walkie: all null. */
export async function readWalkieTokens(kit: WalkieTokenKit, storage: WalkieTokenStorage): Promise<PushWalkieTokens> {
  if (!kit.isWalkieAvailable) return { pttToken: null, watch: null }
  return { pttToken: await kit.pushToTalkToken(), watch: await storedWatch(kit, storage) }
}
