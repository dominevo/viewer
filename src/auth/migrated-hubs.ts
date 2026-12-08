/**
 * Hub addresses the desktop shell carried over from the old pre-bundle desktop viewer.
 *
 * The shell keeps them until the viewer acknowledges them. The viewer persists them in its own
 * store (the login screen offers them as suggestions), and only THEN tells the shell to forget.
 * Both bridge methods are feature-detected (an older shell lacks them) and the payload is
 * narrowed, never cast. Pure: the screen wires the persistence and the log.
 */
import { isValidServerUrl } from './handoff.js'
import type { DiscoveredHub } from '../connection/hub-discovery-model.js'

/** The most addresses kept; an old viewer never had more hubs than this. */
export const MAX_MIGRATED_HUB_URLS = 8

/** The key of a migrated address: no trailing slash, so `https://h/` and `https://h` are one. */
function normalise(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

/** The valid http(s) addresses of an untrusted payload: trimmed, deduped, bounded. */
export function narrowMigratedHubUrls(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const entries: readonly unknown[] = raw
  for (const entry of entries) {
    if (typeof entry !== 'string' || !isValidServerUrl(entry)) continue
    const url = normalise(entry)
    if (!out.includes(url)) out.push(url)
    if (out.length >= MAX_MIGRATED_HUB_URLS) break
  }
  return out
}

/** The stored list after adding `incoming`: what was kept first, then the new ones, bounded. */
export function mergeMigratedHubUrls(existing: readonly string[], incoming: readonly string[]): readonly string[] {
  return narrowMigratedHubUrls([...existing, ...incoming])
}

/** The suggestion rows for the migrated addresses, skipping any a discovered hub already offers. */
export function migratedHubSuggestions(urls: readonly string[], discovered: readonly DiscoveredHub[]): readonly DiscoveredHub[] {
  const known = new Set(discovered.flatMap((hub) => [hub.url, hub.httpUrl, ...hub.publicUrls]))
  const rows: DiscoveredHub[] = []
  for (const url of urls) {
    if (known.has(url)) continue
    let name = url
    try {
      name = new URL(url).host
    } catch {
      // narrowed already; the address itself is the label
    }
    rows.push({ key: `migrated:${url}`, hubId: null, nodeId: null, version: null, url, httpUrl: null, publicUrls: [], name })
  }
  return rows
}

/** What to fill an empty address field with: the first migrated address, or null. */
export function prefillUrl(current: string, lastServerUrl: string | null, urls: readonly string[]): string | null {
  const blank = current.trim().length === 0 || /^https?:\/\/$/i.test(current.trim())
  return blank && lastServerUrl === null ? (urls[0] ?? null) : null
}

export interface MigratedHubsBridge {
  readonly read: () => Promise<unknown>
  readonly ack: () => Promise<unknown>
}

/** The two methods, or null when this shell lacks either (an older shell). */
export function migratedHubsBridge(bridge: object | null): MigratedHubsBridge | null {
  if (bridge === null) return null
  const read: unknown = Reflect.get(bridge, 'migratedHubUrls')
  const ack: unknown = Reflect.get(bridge, 'ackMigratedHubUrls')
  if (typeof read !== 'function' || typeof ack !== 'function') return null
  return {
    read: async () => Reflect.apply(read, bridge, []),
    ack: async () => Reflect.apply(ack, bridge, []),
  }
}

export interface MigratedHubsLog {
  warn(scope: string, message: string, data?: Record<string, unknown>): void
}

export interface ImportDeps {
  /** Writes the addresses to the viewer's store; a throw means they are NOT kept. */
  readonly persist: (urls: readonly string[]) => Promise<void>
  readonly log: MigratedHubsLog
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * Reads the shell's migrated addresses, persists them, then acknowledges. Returns what was
 * persisted ([] for a shell without the methods, an empty or failed read, or a failed persist).
 * A failed read or ack is logged and changes nothing; the shell is never told to forget what
 * was not persisted.
 */
export async function importMigratedHubs(bridge: object | null, deps: ImportDeps): Promise<readonly string[]> {
  const methods = migratedHubsBridge(bridge)
  if (methods === null) return []
  let urls: readonly string[]
  try {
    urls = narrowMigratedHubUrls(await methods.read())
  } catch (err) {
    deps.log.warn('login', 'Migrated hub addresses unreadable', { message: message(err) })
    return []
  }
  if (urls.length === 0) return []
  try {
    await deps.persist(urls)
  } catch (err) {
    deps.log.warn('login', 'Migrated hub addresses not persisted', { message: message(err) })
    return []
  }
  try {
    await methods.ack()
  } catch (err) {
    deps.log.warn('login', 'Migrated hub addresses not acknowledged', { message: message(err) })
  }
  return urls
}
