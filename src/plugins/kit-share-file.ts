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

/** A phone's file system takes a name of 255 bytes; the rest is left for the " (1)" a destination may add. */
const MAX_NAME_BYTES = 240
/** A longer end is not an extension but a sentence with a full stop in it. */
const MAX_EXTENSION_BYTES = 32

/** Of one character, as UTF-8. */
function characterBytes(character: string): number {
  const code = character.codePointAt(0) ?? 0
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

const utf8Bytes = (text: string): number => [...text].reduce((sum, character) => sum + characterBytes(character), 0)

/** The start of `text` that fits in `limit` bytes, whole characters only. */
function firstBytes(text: string, limit: number): string {
  let kept = ''
  let used = 0
  for (const character of text) {
    used += characterBytes(character)
    if (used > limit) break
    kept += character
  }
  return kept
}

/** A name too long is shortened before its extension, which tells the destination what the file is. */
function shortenName(name: string): string {
  if (utf8Bytes(name) <= MAX_NAME_BYTES) return name
  const dot = name.lastIndexOf('.')
  const end = dot > 0 ? name.slice(dot) : ''
  const extension = utf8Bytes(end) <= MAX_EXTENSION_BYTES ? end : ''
  return `${firstBytes(name.slice(0, name.length - extension.length), MAX_NAME_BYTES - utf8Bytes(extension))}${extension}`
}

/** Half of a two-part character, which no address can carry. */
const isHalfCharacter = (character: string): boolean => /^[\ud800-\udfff]$/.test(character)

/** A name that cannot leave the cache folder or hide as a dotfile; an empty one becomes `file`. */
export function safeFileName(name: string): string {
  const whole = [...name].map((character) => (isHalfCharacter(character) ? '_' : character)).join('')
  const cleaned = whole.replace(/[\\/\u0000-\u001f:*?"<>|]+/g, '_').replace(/^\.+/, '').trim()
  return cleaned === '' ? 'file' : shortenName(cleaned)
}

/**
 * The address of a file called `fileName` in `folder`. The phone parses it as a URI and decodes its path, so a name
 * put in as it is could leave the folder (`%2E%2E%2F`) or lose its end (`a#b.txt`).
 */
export const fileAddress = (folder: string, fileName: string): string => `${folder}${encodeURIComponent(fileName)}`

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
  const uri = fileAddress(folder, fileName)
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
