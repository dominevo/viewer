/**
 * Hub addresses the desktop shell carried over from the old pre-bundle desktop viewer.
 *
 * The shell keeps them until the viewer acknowledges them. The viewer persists them in its own
 * store (the login screen offers them as suggestions), and only THEN tells the shell to forget.
 * Both bridge methods are feature-detected (an older shell lacks them) and the payload is
 * narrowed, never cast. Pure: the screen wires the persistence and the log.
 */
import { isValidServerUrl } from './handoff.js'
import { probeCandidate, type CandidateProbeDeps } from '../connection/candidate-probe.js'
import type { DiscoveredHub } from '../connection/hub-discovery-model.js'
import { HUB_PICK_TIMEOUT_MS } from '../connection/hub-reach.js'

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

/** The lower-cased hostname of an address (port and scheme ignored), or null when it does not parse. */
function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

/**
 * The suggestion rows for the migrated addresses. A migrated address is dropped when its HOSTNAME is
 * one any address of a discovered hub already offers (port and scheme ignored: the discovered row
 * carries the live port), and addresses sharing a hostname collapse to the first. Intended: a second
 * hub on the same host and another port is still listed by discovery itself; only a MIGRATED guess,
 * which has no live port, gives way.
 */
export function migratedHubSuggestions(urls: readonly string[], discovered: readonly DiscoveredHub[]): readonly DiscoveredHub[] {
  const known = new Set<string>()
  for (const hub of discovered) {
    for (const address of [hub.url, hub.httpUrl, ...hub.publicUrls]) {
      const host = address === null ? null : hostnameOf(address)
      if (host !== null) known.add(host)
    }
  }
  const rows: DiscoveredHub[] = []
  for (const url of urls) {
    const host = hostnameOf(url)
    if (host !== null) {
      if (known.has(host)) continue
      known.add(host)
    }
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

export interface VerifyMigratedDeps extends CandidateProbeDeps {
  readonly log: MigratedHubsLog
  /** Addresses already reported dropped; a re-run does not repeat the line. */
  readonly reported?: Set<string>
}

/**
 * The migrated addresses whose `/health` answered, in the given order. A dead or silent address is
 * dropped from the result (the stored list is untouched) and logged once.
 */
export async function verifyMigratedHubUrls(
  urls: readonly string[],
  deps: VerifyMigratedDeps,
  timeoutMs: number = HUB_PICK_TIMEOUT_MS,
): Promise<readonly string[]> {
  const results = await Promise.all(urls.map((url) => probeCandidate(url, timeoutMs, deps)))
  const alive: string[] = []
  for (const result of results) {
    if (result.ok) {
      alive.push(result.url)
      continue
    }
    if (deps.reported?.has(result.url) === true) continue
    deps.reported?.add(result.url)
    deps.log.warn('login', 'Migrated hub address did not answer; not offered', {
      url: result.url,
      status: result.status,
      error: result.error,
    })
  }
  return alive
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
