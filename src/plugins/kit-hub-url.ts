/**
 * kit-hub-url — the two hub-address helpers a plugin (and the kit's own share hooks) use: a path made
 * absolute on the connected hub, and the credential a URL needs on this platform.
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { isHubOrigin } from '../lib/hub-origin.js'

/** `(path) => absolute URL` on the connected hub; an absolute URL passes through. */
export function useHubUrl(): (path: string) => string {
  const { serverUrl } = useThumbAuth()
  return useCallback(
    (path: string): string => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(path) || serverUrl === null) return path
      return `${serverUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
    },
    [serverUrl],
  )
}

/** `(url) => headers` for an Image / Video source: the hub credential the platform needs for that URL, else `undefined`. */
export function useAuthHeaders(): (url: string) => Record<string, string> | undefined {
  const { token } = useServer()
  return useCallback(
    (url: string) => (token !== null && shouldAttachSnapshotBearer({ platform: Platform.OS, uri: url, token }) ? { Authorization: `Bearer ${token}` } : undefined),
    [token],
  )
}

export { isHubOrigin }

/** `(url) => headers`: the hub credential, but ONLY for an address on the hub's own origin; a foreign address gets none. */
export function useHubOnlyAuthHeaders(): (url: string) => Record<string, string> | undefined {
  const { serverUrl } = useThumbAuth()
  const authHeaders = useAuthHeaders()
  return useCallback((url: string) => (isHubOrigin(serverUrl, url) ? authHeaders(url) : undefined), [serverUrl, authHeaders])
}
