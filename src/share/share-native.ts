/**
 * share-native — the JS side of the `ShareInbox` native module (it lives in the push-kit package, which already
 * carries the App Group): where the iOS share extension writes, and the Android share intent as an inbox.
 *
 * `native` is null on the web and in a binary built before the module existed (an OTA reaching an older build):
 * every function then answers "nothing", and importing this file never throws.
 */
import { requireOptionalNativeModule } from 'expo'

interface ShareInboxNative {
  /** iOS: the App Group container as a `file://` URL ending in `/`; `null` when the group is not provisioned. */
  readonly appGroupUrl?: () => string | null
  /** Android: copies the content URIs of a pending share intent into `shared-inbox/<id>/` in the cache; the inbox id, or `null`. */
  readonly consumeShareIntent?: () => Promise<string | null>
  /** Android: a share intent that arrives while the app runs is an `onShareInbox` event. */
  readonly addListener?: (event: 'onShareInbox', listener: (body: { readonly inboxId: string }) => void) => { remove: () => void }
}

const native = requireOptionalNativeModule<ShareInboxNative>('ShareInbox')

export function appGroupUrl(): string | null {
  try {
    return native?.appGroupUrl?.() ?? null
  } catch {
    return null
  }
}

export async function consumeShareIntent(): Promise<string | null> {
  try {
    return (await native?.consumeShareIntent?.()) ?? null
  } catch {
    return null
  }
}

export function onShareInbox(listener: (inboxId: string) => void): () => void {
  const subscription = native?.addListener?.('onShareInbox', (body) => listener(body.inboxId))
  return () => subscription?.remove()
}
