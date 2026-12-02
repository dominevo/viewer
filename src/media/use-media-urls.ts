/**
 * use-media-urls — the media data plane's base address and credential.
 *
 * The base is the "media origin" (`media-origin.ts`): elected once per
 * connection EPOCH (every transition to `connected` — a resume, a network
 * change reconnect, a route move), never pinned across them. Until the
 * election answers, and whenever it fails, it is the connected hub.
 *
 * The bearer is judged against the origin the request actually goes to.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useServer } from '../app/ServerProvider.js'
import { raceCandidates } from '../connection/candidate-probe.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { currentPageProtocol } from '../connection/endpoint-discovery.js'
import { absoluteMediaPath } from '../data/event-media-url.js'
import { shouldAttachSnapshotBearer, snapshotPageOrigin } from '../data/snapshot-image-auth.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { fetchRoleEndpoints, raceDeps, resolveMediaOrigin } from './media-origin.js'
import { buildMediaUrls, type MediaUrls } from './media-urls.js'

export const MEDIA_ORIGIN_KEY = ['v2', 'media', 'origin'] as const

export function useMediaUrls(): MediaUrls {
  const { serverUrl } = useThumbAuth()
  const { token } = useServer()
  const { controller, state } = useConnection()
  const connected = state === 'connected'

  // One epoch per arrival at `connected`: the network the origin was elected on is not the one after a reconnect.
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    if (connected) setEpoch((e) => e + 1)
  }, [connected])

  const [failedOrigin, setFailedOrigin] = useState<string | null>(null)
  useEffect(() => setFailedOrigin(null), [epoch])

  const elect = useQuery({
    queryKey: [...MEDIA_ORIGIN_KEY, serverUrl, epoch],
    enabled: connected && epoch > 0 && serverUrl !== null,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<string> => {
      const system = controller.getSystem()
      const client = system === null || system === undefined ? null : (system.trpcClient as Record<string, unknown>)
      const origin = await resolveMediaOrigin(serverUrl ?? '', {
        fetchRole: (roleId) => fetchRoleEndpoints(client, roleId),
        race: (urls, timeoutMs) => raceCandidates(urls, timeoutMs, raceDeps()),
        pageProtocol: currentPageProtocol(),
        webPageOrigin: Platform.OS === 'web' ? snapshotPageOrigin() : null,
      })
      return origin.url
    },
  })

  const elected = elect.data ?? serverUrl
  const origin = failedOrigin !== null && failedOrigin === elected ? serverUrl : elected
  const settled = serverUrl === null || !connected || (epoch > 0 && elect.data !== undefined)
  const reportOriginFailure = useCallback(() => {
    if (origin !== null && origin !== serverUrl) setFailedOrigin(origin)
  }, [origin, serverUrl])
  const bearer = shouldAttachSnapshotBearer({ platform: Platform.OS, uri: origin, token }) ? token : null

  return useMemo(
    () => buildMediaUrls({ serverUrl: origin, bearer }, absoluteMediaPath, { settled, reportOriginFailure }),
    [origin, bearer, settled, reportOriginFailure],
  )
}
