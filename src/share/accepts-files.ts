/**
 * accepts-files — the app-source `rn-plugin` entry field that says an app takes files from the share sheet.
 *
 *   acceptsFiles?: { route: string; maxBytes?: number }
 *
 * PROPOSED server contract (planning#1264): nothing on the hub sends it yet. Parsed at the boundary; an absent
 * or invalid field means the app is not offered.
 */
import { isRecord } from '../data/cap-query.js'

export interface AcceptsFiles {
  /** The plugin's own path that receives the files; it always starts with `/` and carries no query. */
  readonly route: string
  /** The largest single file the app takes, in bytes. Absent: no limit. */
  readonly maxBytes?: number
}

export function parseAcceptsFiles(raw: unknown): AcceptsFiles | null {
  if (!isRecord(raw)) return null
  const { route, maxBytes } = raw
  if (typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || /[?#\s]/.test(route)) return null
  if (maxBytes === undefined) return { route }
  // A limit that is present but unreadable is a broken declaration, not "no limit".
  if (typeof maxBytes !== 'number' || !Number.isFinite(maxBytes) || maxBytes <= 0) return null
  return { route, maxBytes: Math.floor(maxBytes) }
}
