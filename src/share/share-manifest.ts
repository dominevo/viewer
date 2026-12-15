/**
 * share-manifest — the file the share extension (iOS) and the intent intake (Android) write beside the files
 * they copied: `shared-inbox/<inboxId>/manifest.json`. Parsed defensively: the writer is native code in a
 * different process, possibly an older build, and the inbox lives on disk between launches.
 */
import { isRecord } from '../data/cap-query.js'

export const MANIFEST_FILE = 'manifest.json'

/** One shared file as the writer described it. `file` is the name of the copy inside the inbox folder. */
export interface SharedManifestEntry {
  readonly file: string
  /** The name the sender gave it (what a person recognises). */
  readonly name: string
  /** Bytes, or `null` when the writer could not say. */
  readonly size: number | null
  readonly mimeType: string | null
}

/** An inbox id is a folder name: letters, digits and dashes only, so it can never leave the inbox root. */
export function isInboxId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(value)
}

/** A file name inside the inbox folder: one path segment, never a traversal. */
function isLocalFileName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value !== '.' && value !== '..' && !/[\\/]/.test(value) && value !== MANIFEST_FILE
}

function parseEntry(raw: unknown): SharedManifestEntry | null {
  if (!isRecord(raw) || !isLocalFileName(raw.file)) return null
  const name = typeof raw.name === 'string' && raw.name !== '' ? raw.name : raw.file
  const size = typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0 ? raw.size : null
  const mimeType = typeof raw.mimeType === 'string' && raw.mimeType !== '' ? raw.mimeType : null
  return { file: raw.file, name, size, mimeType }
}

/** The entries of a manifest text; an unreadable manifest or one with no usable entry is `null` (the inbox is gone). */
export function parseShareManifest(text: string): readonly SharedManifestEntry[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.files)) return null
  const entries = parsed.files.map(parseEntry).filter((entry): entry is SharedManifestEntry => entry !== null)
  return entries.length === 0 ? null : entries
}
