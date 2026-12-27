/**
 * `useKitShareMedia` — hand an image or other media, by URL, to the operator through the system share
 * sheet (host API 16). The hub credential the platform needs for that URL is attached by the host, so a
 * plugin names only the address (absolute, or a hub path). The credential follows `useAuthHeaders`: the connected hub, or an address elected for it; an address on any other origin is fetched without it. Native: fetch to the cache, then the share
 * sheet. Web: fetch to a blob, then Web Share or a download. A saved copy is `useMediaDownload`.
 * `shareTemporary` (host API 31) leaves no copy on the phone and never downloads in a browser; `canShare` says
 * beforehand whether there is a share panel at all (`kit-share-temporary.ts`).
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'

import { log } from '../lib/logger.js'
import { whileWorking } from '../lib/running-work.js'
import { shareFile } from '../lib/share-file.js'
import { useAuthHeaders, useHubUrl } from './kit-hub-url.js'
import { fileAddress, safeFileName, type KitShareFileResult } from './kit-share-file.js'
import { mediaFileName, mediaMimeType } from './kit-share-media-model.js'
import { canShareFile, shareTemporaryCopy, type KitShareCandidate, type KitShareTemporaryOptions, type KitShareTemporaryResult } from './kit-share-temporary.js'

export interface KitShareMediaRequest {
  /** An absolute URL, or a path on the connected hub (`/api/...`). */
  readonly url: string
  /** The name offered to the destination; default is the URL's file name. */
  readonly fileName?: string
  /** Default is implied by the extension, else `image/jpeg`. */
  readonly mimeType?: string
}

export interface KitShareMedia {
  /** Never throws: any failure is `failed`. `shared`: the share sheet took it. `downloaded`: the browser saved it. */
  readonly share: (request: KitShareMediaRequest) => Promise<KitShareFileResult>
  /**
   * Host API 31: the same panel, with the copy deleted when it closes, and progress and a cancel while the copy
   * arrives. Never throws, and never downloads in a browser: `unavailable` there. A type nobody named and the
   * file name does not imply is plain bytes.
   */
  readonly shareTemporary: (request: KitShareMediaRequest, options?: KitShareTemporaryOptions) => Promise<KitShareTemporaryResult>
  /** Host API 31: whether this device or browser has a share panel for such a file. Hide the action when it is false. */
  readonly canShare: (file?: KitShareCandidate) => boolean
}

const SHARE_FOLDER = 'kit-share/'
const BLOB_URL_LIFETIME_MS = 10_000
const PLAIN_BYTES = 'application/octet-stream'

export interface MediaShareTarget {
  readonly url: string
  readonly headers: Record<string, string> | undefined
  readonly fileName: string
  readonly mime: string
}

async function shareOnWeb({ url, headers, fileName, mime }: MediaShareTarget): Promise<KitShareFileResult> {
  const response = await fetch(url, headers === undefined ? {} : { headers })
  if (!response.ok) return 'failed'
  const blobUrl = URL.createObjectURL(await response.blob())
  try {
    return (await shareFile({ uri: blobUrl, mime, fileName })) ? 'downloaded' : 'failed'
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), BLOB_URL_LIFETIME_MS)
  }
}

async function shareOnNative({ url, headers, fileName, mime }: MediaShareTarget): Promise<KitShareFileResult> {
  const folder = `${FileSystem.cacheDirectory ?? ''}${SHARE_FOLDER}`
  await FileSystem.deleteAsync(folder, { idempotent: true })
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
  const { uri, status } = await FileSystem.downloadAsync(url, fileAddress(folder, fileName), {
    headers: headers ?? {},
    // FOREGROUND: the default background session aborts the app on iOS 27.
    sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
  })
  if (status < 200 || status >= 300) return 'failed'
  return (await shareFile({ uri, mime, fileName })) ? 'shared' : 'failed'
}

export async function shareKitMedia(target: MediaShareTarget): Promise<KitShareFileResult> {
  try {
    return Platform.OS === 'web' ? await shareOnWeb(target) : await whileWorking('download', () => shareOnNative(target))
  } catch (error) {
    log.warn('kit-share-media', 'share failed', { error: error instanceof Error ? error.message : String(error) })
    return 'failed'
  }
}

export function useKitShareMedia(): KitShareMedia {
  const hubUrl = useHubUrl()
  const authHeaders = useAuthHeaders()
  const share = useCallback(
    async (request: KitShareMediaRequest): Promise<KitShareFileResult> => {
      try {
        const url = hubUrl(request.url)
        const mime = mediaMimeType(request.url, request.fileName, request.mimeType)
        const fileName = safeFileName(mediaFileName(request.url, request.fileName, mime))
        return await shareKitMedia({ url, headers: authHeaders(url), fileName, mime })
      } catch (error) {
        log.warn('kit-share-media', 'share failed', { error: error instanceof Error ? error.message : String(error) })
        return 'failed'
      }
    },
    [hubUrl, authHeaders],
  )
  const shareTemporary = useCallback(
    async (request: KitShareMediaRequest, options?: KitShareTemporaryOptions): Promise<KitShareTemporaryResult> => {
      try {
        const url = hubUrl(request.url)
        const mime = mediaMimeType(request.url, request.fileName, request.mimeType, PLAIN_BYTES)
        // A name the app gave is kept as it is: `README` stays `README`.
        const fileName = safeFileName(request.fileName ?? mediaFileName(request.url, undefined, mime))
        return await shareTemporaryCopy({ url, headers: authHeaders(url), fileName, mime }, options)
      } catch (error) {
        log.warn('kit-share-media', 'share failed', { error: error instanceof Error ? error.message : String(error) })
        return 'failed'
      }
    },
    [hubUrl, authHeaders],
  )
  return { share, shareTemporary, canShare: canShareFile }
}
