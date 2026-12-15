/**
 * `useKitShareFile` — hand a text file to the operator: a download on the web, the system share
 * sheet on the phone. Built over the viewer's own `shareFile` / `saveFile` (`lib/share-file.ts`) and
 * `expo-file-system`, both already shipped: no new native module.
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'

import { log } from '../lib/logger.js'
import { saveFile, shareFile } from '../lib/share-file.js'

export interface KitShareFileRequest {
  /** The file name offered to the destination, extension included (`rules.json`). */
  readonly name: string
  /** `application/json`, `text/csv`, `text/plain`, … */
  readonly mimeType: string
  readonly text: string
}

/** `shared`: the share sheet took it. `downloaded`: the browser saved it. `failed`: the operator got nothing. */
export type KitShareFileResult = 'shared' | 'downloaded' | 'failed'

export interface KitShareFile {
  readonly share: (request: KitShareFileRequest) => Promise<KitShareFileResult>
}

/** A name that cannot leave the cache folder or hide as a dotfile; an empty one becomes `file`. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f:*?"<>|]+/g, '_').replace(/^\.+/, '').trim()
  return cleaned === '' ? 'file' : cleaned.slice(0, 120)
}

/** The cache subfolder shared files are written to. */
const SHARE_FOLDER = 'kit-share/'

/** How long a web blob address stays valid after the download starts. */
const BLOB_URL_LIFETIME_MS = 10_000

async function shareOnWeb({ name, mimeType, text }: KitShareFileRequest): Promise<KitShareFileResult> {
  if (typeof URL === 'undefined' || typeof Blob === 'undefined') return 'failed'
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }))
  try {
    return (await saveFile({ uri: url, mime: mimeType, fileName: safeFileName(name) })) ? 'downloaded' : 'failed'
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_LIFETIME_MS)
  }
}

async function shareOnNative({ name, mimeType, text }: KitShareFileRequest): Promise<KitShareFileResult> {
  const fileName = safeFileName(name)
  const folder = `${FileSystem.cacheDirectory ?? ''}${SHARE_FOLDER}`
  // Earlier shared files are not kept: the folder is emptied before each write.
  await FileSystem.deleteAsync(folder, { idempotent: true })
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true })
  const uri = `${folder}${fileName}`
  await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 })
  return (await shareFile({ uri, mime: mimeType, fileName })) ? 'shared' : 'failed'
}

/** Never throws: any failure is `failed`. */
export async function shareKitFile(request: KitShareFileRequest): Promise<KitShareFileResult> {
  try {
    return Platform.OS === 'web' ? await shareOnWeb(request) : await shareOnNative(request)
  } catch (error) {
    log.warn('kit-share-file', 'share failed', { error: error instanceof Error ? error.message : String(error) })
    return 'failed'
  }
}

export function useKitShareFile(): KitShareFile {
  const share = useCallback((request: KitShareFileRequest) => shareKitFile(request), [])
  return { share }
}
