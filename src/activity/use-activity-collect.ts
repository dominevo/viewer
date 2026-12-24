/**
 * use-activity-collect — Download / Share for an Activity item.
 *
 * A snapshot is a local file: both go straight to `share-file`. An export is a
 * file on the hub: its download URL is RESOLVED (the cap picks the node that
 * holds it), then fetched with the session Bearer — the same recipe the Library
 * detail uses — and handed over.
 */
import { useCallback, useMemo } from 'react'
import { Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { useMediaDownloadOutcome } from '../components/media/use-media-download.js'
import { useResolveDownloadUrl } from '../data/use-exports.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { headersForOrigin } from '../connection/trusted-origins.js'
import { saveFile, shareFile } from '../lib/share-file.js'
import type { DisplayItem } from './hub-jobs-model.js'

export interface ActivityCollect {
  /** Both resolve `false` when the operator got nothing and has not been told why. */
  readonly download: (item: DisplayItem) => Promise<boolean>
  readonly share: (item: DisplayItem) => Promise<boolean>
}

export function useActivityCollect(): ActivityCollect {
  const { token } = useServer()
  const { serverUrl: hubUrl } = useThumbAuth()
  const resolveDownloadUrl = useResolveDownloadUrl()
  const downloadMedia = useMediaDownloadOutcome()

  const headers = useMemo<Record<string, string> | undefined>(
    () => (token === null ? undefined : { Authorization: `Bearer ${token}` }),
    [token],
  )

  // `false` makes the list raise its own "could not be delivered" notice, so it is
  // kept for a failure nobody has explained yet: inside the desktop window the
  // downloader tells the person why itself (`failed-told`).
  const downloadExport = useCallback(
    async (exportId: string): Promise<boolean> => {
      const url = await resolveDownloadUrl(exportId)
      if (url === null) return false
      const outcome = await downloadMedia({
        url,
        fileName: `export-${exportId}.mp4`,
        mime: 'video/mp4',
        ...(headers === undefined ? {} : { headers }),
      })
      return outcome !== 'failed'
    },
    [downloadMedia, headers, resolveDownloadUrl],
  )

  // Native: the downloader already ends in the share sheet, so sharing IS
  // downloading there. On the web the downloader opens the URL; sharing needs
  // the bytes (the session Bearer cannot ride a share), so they are fetched
  // first and offered to the browser's share sheet as a file.
  const shareExport = useCallback(
    async (exportId: string): Promise<boolean> => {
      if (Platform.OS !== 'web') return downloadExport(exportId)
      const url = await resolveDownloadUrl(exportId)
      if (url === null) return false
      try {
        // The hub may answer with an absolute address: the Bearer rides only the connected hub or an address elected for it.
        const response = await fetch(url, { headers: headersForOrigin(hubUrl, url, headers) })
        if (!response.ok) return false
        const uri = URL.createObjectURL(await response.blob())
        return await shareFile({ uri, mime: 'video/mp4', fileName: `export-${exportId}.mp4` })
      } catch {
        return false
      }
    },
    [downloadExport, headers, hubUrl, resolveDownloadUrl],
  )

  const download = useCallback(
    async (item: DisplayItem): Promise<boolean> => {
      if (item.kind === 'job' || item.kind === 'app-update') return false
      if (item.kind === 'hub-job') return item.exportId === null ? false : downloadExport(item.exportId)
      if (item.kind === 'export') return downloadExport(item.exportId)
      return saveFile({ uri: item.fileUri, mime: item.mime, fileName: `snapshot-${item.createdAt}.jpg` })
    },
    [downloadExport],
  )

  const share = useCallback(
    async (item: DisplayItem): Promise<boolean> => {
      if (item.kind === 'job' || item.kind === 'app-update') return false
      if (item.kind === 'hub-job') return item.exportId === null ? false : shareExport(item.exportId)
      if (item.kind === 'export') return shareExport(item.exportId)
      return shareFile({ uri: item.fileUri, mime: item.mime, fileName: `snapshot-${item.createdAt}.jpg` })
    },
    [shareExport],
  )

  return useMemo(() => ({ download, share }), [download, share])
}
