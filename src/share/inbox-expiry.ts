/**
 * inbox-expiry — which inbox folders are old enough to delete on app start.
 */
export const INBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface InboxFolder {
  readonly id: string
  /** Epoch ms the folder was last written, or `null` when the platform could not say. */
  readonly modifiedMs: number | null
}

/** Folders older than the age limit. An unknown time is expired: nothing else would ever clean it. */
export function expiredInboxes(folders: readonly InboxFolder[], nowMs: number, maxAgeMs: number = INBOX_MAX_AGE_MS): readonly string[] {
  return folders.filter((folder) => folder.modifiedMs === null || nowMs - folder.modifiedMs >= maxAgeMs).map((folder) => folder.id)
}
