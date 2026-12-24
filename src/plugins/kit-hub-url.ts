/**
 * kit-hub-url — the two hub-address helpers a plugin (and the kit's own share hooks) use: a path made
 * absolute on the connected hub, and the credential a URL needs on this platform.
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { mayCarryHubCredential } from '../connection/trusted-origins.js'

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

/**
 * `(url) => headers` for an Image / Video source or a request: the hub credential, else `undefined`.
 *
 * The credential goes to the connected hub and to an address the viewer elected for that hub
 * (`useKitMediaOrigin`), and to nothing else: an address on another origin gets none, whoever named
 * it. A local file and a signed link get none either. The rule is asked when the function is CALLED
 * (`mayCarryHubCredential` reads the elections as they stand), so a function kept from an earlier
 * render answers for an address elected since.
 */
export function useAuthHeaders(): (url: string) => Record<string, string> | undefined {
  const { token } = useServer()
  const { serverUrl } = useThumbAuth()
  return useCallback(
    (url: string) =>
      token !== null && shouldAttachSnapshotBearer({ platform: Platform.OS, uri: url, token }) && mayCarryHubCredential(serverUrl, url)
        ? { Authorization: `Bearer ${token}` }
        : undefined,
    [token, serverUrl],
  )
}
