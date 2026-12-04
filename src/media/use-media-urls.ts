/**
 * use-media-urls — the media data plane's base address and credential.
 *
 * The base is the "media origin" (`media-origin.ts`), elected by `useRoleOrigin` once per
 * connection EPOCH. Until the election answers, and whenever it fails, it is the connected hub.
 *
 * The bearer is judged against the origin the request actually goes to.
 */
import { useMemo } from 'react'
import { Platform } from 'react-native'
import { useServer } from '../app/ServerProvider.js'
import { useRoleOrigin } from '../connection/use-role-origin.js'
import { absoluteMediaPath } from '../data/event-media-url.js'
import { shouldAttachSnapshotBearer } from '../data/snapshot-image-auth.js'
import { MEDIA_ROLE_ID } from './media-origin.js'
import { buildMediaUrls, type MediaUrls } from './media-urls.js'

export const MEDIA_ORIGIN_KEY = ['v2', 'media', 'origin'] as const

export function useMediaUrls(): MediaUrls {
  const { token } = useServer()
  const { origin, settled, reportFailure } = useRoleOrigin(MEDIA_ROLE_ID, MEDIA_ORIGIN_KEY)
  const bearer = shouldAttachSnapshotBearer({ platform: Platform.OS, uri: origin, token }) ? token : null
  return useMemo(
    () => buildMediaUrls({ serverUrl: origin, bearer }, absoluteMediaPath, { settled, reportOriginFailure: reportFailure }),
    [origin, bearer, settled, reportFailure],
  )
}
