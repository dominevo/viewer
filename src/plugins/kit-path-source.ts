/**
 * kit-path-source — a node's disk as a `PathSource` (the headless path model of the ui-library), over
 * the hub's `filesystem-browse` capability. It is what the folder sheet of a `node-path` settings
 * field browses. Read-only: the viewer offers no "new folder".
 *
 * Browsing is not confined: the top is the node's real `/`, as in the admin UI. The capability's
 * allowed roots are where a folder may be CREATED, not where one may be read, so they are used only
 * for a node that refuses `/` (an older framework that confines browsing): the sheet then starts from
 * the allowed roots that exist, each at the path the node resolves it to, and stays inside them.
 *
 * A hub without the capability, or a session it refuses, is `PathBrowseUnavailableError` — never an
 * empty folder. The v11 client THROWS for both (NOT_FOUND / FORBIDDEN); a `null` answer is read the same.
 */
import type { PathEntry, PathListing, PathSource } from '@dominevo/ui-library/headless'

import { isForbiddenError } from '../auth/forbidden.js'
import { isMissingProcedureError } from '../auth/missing-procedure.js'
import { isWithinRoot } from '../components/ui/folder-sheet-model.js'
import { log } from '../lib/logger.js'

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

const TOP = '/'

export function kitPathSource(call: PathBrowseCall, nodeId: string): PathSource {
  // Set only when `/` was refused: the roots browsing is then kept inside.
  let confinedTo: readonly string[] | null = null

  const browseRaw = async (path: string): Promise<PathListing> => {
    try {
      return parsePathListing(await call('browse', { nodeId, path }))
    } catch (error: unknown) {
      throw isForbiddenError(error) ? new PathBrowseUnavailableError() : error
    }
  }

  /** The allowed roots; a hub without the procedure, or one that refuses the session, is "unavailable". */
  const allowedRoots = async (): Promise<readonly string[]> => {
    let raw: unknown
    try {
      raw = await call('listAllowedRoots', { nodeId })
    } catch (error: unknown) {
      throw isMissingProcedureError(error) || isForbiddenError(error) ? new PathBrowseUnavailableError() : error
    }
    if (raw === null || raw === undefined) throw new PathBrowseUnavailableError()
    return Array.isArray(raw) ? raw.filter((root): root is string => typeof root === 'string' && root !== '') : []
  }

  return {
    roots: async () => {
      try {
        const top = await browseRaw(TOP)
        confinedTo = null
        return [top.path]
      } catch (error: unknown) {
        if (error instanceof PathBrowseUnavailableError) throw error
        // Not a refusal of browsing as such (a timeout, a node that blinked, an older node that
        // confines `/`): said, because the sheet now opens on the allowed roots instead of the disk.
        log.warn('plugin', 'folder browse: the top of the disk did not open; falling back to the allowed roots', {
          nodeId,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      // `/` did not open. Either the hub has no browsing at all (the roots call says so), or this
      // node confines it: keep the roots that open, at the path the node answers for each (a
      // symlinked root lists under its real path).
      const resolved: string[] = []
      for (const root of await allowedRoots()) {
        const listing = await browseRaw(root).catch(() => null)
        if (listing !== null && !resolved.includes(listing.path)) resolved.push(listing.path)
      }
      confinedTo = resolved
      return resolved
    },
    browse: (path) => {
      if (confinedTo === null) return browseRaw(path)
      const inside = confinedTo.some((root) => isWithinRoot(path, root))
      return browseRaw(inside ? path : (confinedTo[0] ?? ''))
    },
  }
}
