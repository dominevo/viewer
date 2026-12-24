/**
 * kit-ai-hub-access — where the hub's plain HTTP routes are and with what credential (planning#1563): what a chat
 * needs besides the hub's client, because its answer is streamed over HTTP.
 *
 * - It is apart from the link of `kit-ai-hub-link.ts` ON PURPOSE. The access token is renewed about every hour; a
 *   link that changed with it would forget what the hub offers and cancel nothing useful. Setting this tells nobody:
 *   it is read when a request is made, so every request carries the token of that moment.
 * - It belongs to one client. Asked for another one it has no answer, so the token of one hub never goes to the next.
 * - The header goes only to the hub itself (`mayCarryHubCredential`). Without a token there is none: a page the hub
 *   serves is signed in by its session cookie.
 */
import { Platform } from 'react-native'

import { headersForOrigin } from '../connection/trusted-origins.js'
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import type { AiHubClient } from './kit-ai-hub-link.js'

export interface AiHubAccess {
  readonly client: AiHubClient
  readonly serverUrl: string
  readonly token: string | null
}

export interface AiHubAddress {
  readonly uri: string
  readonly headers: Readonly<Record<string, string>>
}

export interface AiHubAccessStore {
  /** `null`: there is no hub to call. */
  set(next: AiHubAccess | null): void
  /** The address of a route of that client's hub, and the headers it may carry. `null`: it is not the hub known here. */
  address(client: AiHubClient, path: string): AiHubAddress | null
}

export function createAiHubAccessStore(platform: string = Platform.OS): AiHubAccessStore {
  let access: AiHubAccess | null = null
  return {
    set(next) {
      access = next
    },
    address(client, path) {
      if (access === null || access.client !== client) return null
      const { serverUrl, token } = access
      const uri = `${serverUrl.replace(/\/+$/, '')}${path}`
      const bearer = token !== null && shouldAttachSnapshotBearer({ platform, uri, token }) ? { Authorization: `Bearer ${token}` } : undefined
      return { uri, headers: headersForOrigin(serverUrl, uri, bearer) }
    },
  }
}

/** The one access of this shell. */
export const aiHubAccess: AiHubAccessStore = createAiHubAccessStore()
