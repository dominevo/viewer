/**
 * share-inbox — the app's reading side of `shared-inbox/<inboxId>/`: the manifest, the files, deleting a folder,
 * and the 24 h sweep. iOS keeps the inbox in the App Group container (the extension writes it); Android in the
 * app's cache directory. The pure decisions are in `share-manifest`, `inbox-expiry` and `inbox-tracker`.
 */
import { Platform } from 'react-native'
import * as FileSystem from 'expo-file-system/legacy'

import { log } from '../lib/logger.js'
import { expiredInboxes } from './inbox-expiry.js'
import { isInboxId, MANIFEST_FILE, parseShareManifest, type SharedManifestEntry } from './share-manifest.js'
import { appGroupUrl } from './share-native.js'

export const INBOX_DIR = 'shared-inbox'

function inboxRoot(): string | null {
  if (Platform.OS === 'web') return null
  const base = Platform.OS === 'ios' ? appGroupUrl() : FileSystem.cacheDirectory
  return base === null || base === undefined ? null : `${base.endsWith('/') ? base : `${base}/`}${INBOX_DIR}/`
}

export interface InboxFile extends SharedManifestEntry {
  /** `file://` URI of the copy. */
  readonly uri: string
}

/** The files of an inbox, or `null` when it is gone (never written, swept, or unreadable). */
export async function readInbox(inboxId: string): Promise<readonly InboxFile[] | null> {
  const root = inboxRoot()
  if (root === null || !isInboxId(inboxId)) return null
  const dir = `${root}${inboxId}/`
  try {
    const manifest = parseShareManifest(await FileSystem.readAsStringAsync(`${dir}${MANIFEST_FILE}`))
    if (manifest === null) return null
    const present: InboxFile[] = []
    for (const entry of manifest) {
      const info = await FileSystem.getInfoAsync(`${dir}${entry.file}`)
      if (info.exists) present.push({ ...entry, size: entry.size ?? (info.exists ? info.size : null), uri: `${dir}${entry.file}` })
    }
    return present.length === 0 ? null : present
  } catch {
    return null
  }
}

export async function deleteInbox(inboxId: string): Promise<void> {
  const root = inboxRoot()
  if (root === null || !isInboxId(inboxId)) return
  try {
    await FileSystem.deleteAsync(`${root}${inboxId}/`, { idempotent: true })
  } catch (error) {
    log.warn('share-inbox', 'delete failed', { inboxId, error: error instanceof Error ? error.message : String(error) })
  }
}

/** App start: delete every inbox older than 24 h. Never throws. */
export async function purgeExpiredInboxes(nowMs: number = Date.now()): Promise<void> {
  const root = inboxRoot()
  if (root === null) return
  try {
    const ids = (await FileSystem.readDirectoryAsync(root)).filter(isInboxId)
    const folders = await Promise.all(
      ids.map(async (id) => {
        const info = await FileSystem.getInfoAsync(`${root}${id}/`)
        return { id, modifiedMs: info.exists && typeof info.modificationTime === 'number' ? info.modificationTime * 1000 : null }
      }),
    )
    await Promise.all(expiredInboxes(folders, nowMs).map(deleteInbox))
  } catch {
    // No inbox folder yet: nothing to sweep.
  }
}
