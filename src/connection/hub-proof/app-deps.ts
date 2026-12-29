/** What `proveHub` works with in this app. */
import { fetch as platformFetch } from 'expo/fetch'
import { appEs256 } from './app-es256.js'
import { createHubNonces } from './nonce.js'
import type { ProveHubDeps } from './prove-hub.js'
import { systemNonceSources } from './system-sources.js'

export const appProveHubDeps: ProveHubDeps = {
  /**
   * By name, not the global one: React Native's own `fetch` follows every redirect and gives no body piece by piece.
   * On the web `expo/fetch` is the browser's.
   */
  fetch: (url, init) => platformFetch(url, init),
  nonces: createHubNonces(systemNonceSources),
  verify: appEs256,
  wallNow: () => Date.now(),
}
