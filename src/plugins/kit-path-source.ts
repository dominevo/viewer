/**
 * kit-path-source — a node's disk as a `PathSource` (the headless path model of the ui-library), over
 * the hub's `filesystem-browse` capability. It is what the folder sheet of a `node-path` settings
 * field browses. Read-only: the viewer offers no "new folder".
 *
 * The suggested starting points are the node's allowed roots. The answers are read defensively: a hub
 * without the capability answers nothing, and that is an error here, never an empty folder.
 */
import type { PathEntry, PathListing, PathSource } from '@dominevo/ui-library/headless'

export type PathBrowseMethod = 'browse' | 'listAllowedRoots'

export interface PathBrowseInput {
  readonly nodeId: string
  readonly path?: string
}

/** One read of the `filesystem-browse` capability; `null` when the hub has no such capability or method. */
export type PathBrowseCall = (method: PathBrowseMethod, input: PathBrowseInput) => Promise<unknown>

/** The hub does not offer folder browsing (an older hub, or a session that may not browse). */
export class PathBrowseUnavailableError extends Error {
  constructor() {
    super('folder browsing is not available on this hub')
    this.name = 'PathBrowseUnavailableError'
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bytesOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function entriesOf(raw: unknown): readonly PathEntry[] {
  if (!Array.isArray(raw)) return []
  const out: PathEntry[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = item['name']
    const path = item['path']
    if (typeof name === 'string' && typeof path === 'string') out.push({ name, path })
  }
  return out
}

/** A `browse` answer as a listing; throws when it is not one. */
export function parsePathListing(raw: unknown): PathListing {
  if (raw === null || raw === undefined) throw new PathBrowseUnavailableError()
  if (!isRecord(raw) || typeof raw['path'] !== 'string') throw new Error('unexpected folder listing')
  return {
    path: raw['path'],
    entries: entriesOf(raw['entries']),
    freeBytes: bytesOf(raw['freeBytes']),
    totalBytes: bytesOf(raw['totalBytes']),
  }
}

export function kitPathSource(call: PathBrowseCall, nodeId: string): PathSource {
  return {
    roots: async () => {
      const raw = await call('listAllowedRoots', { nodeId })
      if (raw === null || raw === undefined) throw new PathBrowseUnavailableError()
      return Array.isArray(raw) ? raw.filter((root): root is string => typeof root === 'string' && root !== '') : []
    },
    browse: async (path) => parsePathListing(await call('browse', { nodeId, path })),
  }
}
