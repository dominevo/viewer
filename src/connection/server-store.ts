import { mergeMigratedHubUrls, narrowMigratedHubUrls } from '../auth/migrated-hubs.js'
import type { DiscoveredEndpoint } from './endpoint-discovery.js'
import { sameHubOrigin } from './hub-origin.js'
import type { ProfileAddressVerdict } from './profile-address.js'
import { log } from '../lib/logger.js'

/** Minimal KV surface — satisfied by `@react-native-async-storage/async-storage`
 *  in the app and by an in-memory mock in tests. */
export interface KvStore {
  getItem(key: string): Promise<string | null>
  /** Like `getItem`, but rejects when the store could not be read, where `getItem` may answer null. */
  readItem?(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface ServerConfig {
  readonly id: string
  readonly label: string
  readonly serverUrl: string
  /** The hub's own server name (D861), kept ONLY when the operator set one;
   *  absent means the host label. Refreshed on connect. */
  readonly name?: string
  /** Epoch ms of the last time this server was made active. Absent on a
   *  server saved before the switcher existed. */
  readonly lastUsedAt?: number
  /** Set when the profile's public address no longer answers and the hub does
   *  not announce it any more (see `profile-address.ts`). Cleared by the next
   *  connection that finds it answering again, or replaced by a new address. */
  readonly addressDead?: true
}

/** What happened to the pre-switcher single token on boot. */
export type LegacyTokenMigration = 'none' | 'migrated' | 'dropped'

const K_SERVERS = 'v2.servers'
const K_ACTIVE = 'v2.activeServerId'
/** The ONE global token every server shared before per-server credentials.
 *  Read once by {@link ServerStore.migrateLegacyToken}, then deleted. */
const K_LEGACY_TOKEN = 'v2.token'
/** Last URL the operator ATTEMPTED (written on sign-in taps, before any
 *  redirect/outcome) — so an aborted hub sign-in still prefills next time. */
const K_LAST_URL = 'v2.lastServerUrl'
/** Hub addresses the desktop shell carried over from the old desktop viewer (bounded list, JSON). */
const K_MIGRATED_HUBS = 'v2.migratedHubUrls'
/** Per-server cache of the hub's last-known connection endpoints (LAN-first
 *  candidates). Keyed by server id so each hub keeps its own. */
// i18n-ok: a persisted-storage key, never a translation key
const K_ENDPOINTS = (serverId: string): string => `v2.endpoints.${serverId}`
// i18n-ok: a persisted-storage key, never a translation key
const K_PINNED_ROUTE = (serverId: string): string => `v2.pinnedRoute.${serverId}`
/** Per-server session token, in the SECRETS store. */
// i18n-ok: a persisted-storage key, never a translation key
const K_TOKEN = (serverId: string): string => `v2.token.${secretKeySafe(serverId)}`
/** The key another browser tab's sign-in changes (a `storage` event names it). */
export const sessionTokenKey = K_TOKEN
/** Per-server refresh token (D812), in the SECRETS store. A password-grade
 *  secret: never in the plain kv, never logged. */
// i18n-ok: a persisted-storage key, never a translation key
const K_REFRESH = (serverId: string): string => `v2.refresh.${secretKeySafe(serverId)}`
/** Per-server retry key of a refresh under way (`auth/retry-key.ts`), in the SECRETS store. Holds the refresh token it
 *  is bound to: as secret as that one, never logged. */
// i18n-ok: a persisted-storage key, never a translation key
const K_RETRY = (serverId: string): string => `v2.retrykey.${secretKeySafe(serverId)}`
/** How often that slot could not be read; no secret, in the plain kv. */
// i18n-ok: a persisted-storage key, never a translation key
const K_RETRY_MISSES = (serverId: string): string => `v2.retrykeymisses.${serverId}`
/** A removed server's session kept for its pending revoke, in the SECRETS store. */
// i18n-ok: a persisted-storage key, never a translation key
const K_HELD = (serverId: string): string => `v2.heldsession.${secretKeySafe(serverId)}`

/**
 * A removed server's session, kept ONLY until the revoke of this phone at that hub has been answered
 * (planning#1118): the removal deletes the tokens, and an unreachable hub is retried later with these.
 */
export interface HeldSession {
  readonly serverUrl: string
  readonly token: string
  readonly refreshToken: string | null
  /** The retry-key slot of its renewal (`auth/retry-key.ts`), bound to the refresh token. Never logged. */
  readonly retryKey?: string
}

/** One server's credentials: the access token, and the refresh token a
 *  refreshing session (D812) renews with — `null` for a session without one. */
export interface SessionCredentials {
  readonly token: string
  readonly refreshToken: string | null
}

/** Why a stored refresh token was cleared; logged once, never the token. */
export type RefreshClearReason =
  | 'sign-out'
  | 'hub-refused-session'
  | 'stored-session-unrenewable'
  | 'new-sign-in-without-refresh'

/** What a session write does to the refresh slot: never an ambiguous null. */
export type RefreshWrite =
  | { readonly kind: 'keep' }
  | { readonly kind: 'replace'; readonly token: string }
  | { readonly kind: 'clear'; readonly reason: RefreshClearReason }

/** One write of a server's session: the access token and what happens to the refresh slot. */
export interface SessionWrite {
  readonly token: string
  readonly refresh: RefreshWrite
}

/** A session as a sign-in delivers it, as a write: a null refresh token REPLACES the slot with nothing. */
export function signInWrite(session: SessionCredentials): SessionWrite {
  return {
    token: session.token,
    refresh:
      session.refreshToken === null
        ? { kind: 'clear', reason: 'new-sign-in-without-refresh' }
        : { kind: 'replace', token: session.refreshToken },
  }
}

/**
 * A server id (a URL) as a key the native secure store accepts: it allows only
 * `[A-Za-z0-9._-]`. Every other character — and `_` itself, so the mapping
 * stays injective — becomes `_` plus four hex digits.
 */
export function secretKeySafe(id: string): string {
  let out = ''
  // Per UTF-16 unit, so every escape is exactly `_` + four hex digits.
  for (let i = 0; i < id.length; i++) {
    const ch = id.charAt(i)
    out += /^[A-Za-z0-9.-]$/.test(ch) ? ch : `_${id.charCodeAt(i).toString(16).padStart(4, '0')}`
  }
  return out
}

export interface ServerStoreOptions {
  /** Where tokens live. The secure store on native; defaults to `kv`. */
  readonly secrets?: KvStore
  /** Clock for `lastUsedAt`. */
  readonly now?: () => number
}

/** Persists the list of known dominevo servers, which one is active, and one
 *  auth token PER server. Tokens go through the injected secrets store (the
 *  platform secure store on native); everything else through `kv`. */
export class ServerStore {
  private readonly secrets: KvStore
  private readonly now: () => number

  constructor(
    private readonly kv: KvStore,
    options: ServerStoreOptions = {},
  ) {
    this.secrets = options.secrets ?? kv
    this.now = options.now ?? Date.now
  }

  async getServers(): Promise<ServerConfig[]> {
    const raw = await this.kv.getItem(K_SERVERS)
    if (!raw) return []
    try {
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.filter(isServerConfig) : []
    } catch {
      return []
    }
  }

  /** Insert or replace by id, keeping the stored `lastUsedAt` when the
   *  incoming record does not carry one. */
  async upsertServer(server: ServerConfig): Promise<void> {
    const servers = await this.getServers()
    const existing = servers.find((s) => s.id === server.id)
    const withStamp: ServerConfig =
      server.lastUsedAt === undefined && existing?.lastUsedAt !== undefined
        ? { ...server, lastUsedAt: existing.lastUsedAt }
        : server
    const merged: ServerConfig =
      withStamp.name === undefined && existing?.name !== undefined ? { ...withStamp, name: existing.name } : withStamp
    const next = [...servers.filter((s) => s.id !== server.id), merged]
    await this.kv.setItem(K_SERVERS, JSON.stringify(next))
  }

  /** Set (or clear, with `null`) the hub's custom name on a saved server. */
  async setServerName(id: string, name: string | null): Promise<void> {
    const servers = await this.getServers()
    const next = servers.map((s) => {
      if (s.id !== id) return s
      const { name: _previous, ...rest } = s
      return name === null ? rest : { ...rest, name }
    })
    await this.kv.setItem(K_SERVERS, JSON.stringify(next))
  }

  /**
   * Apply the hub's announcement to a profile's address. Returns the profile
   * when something changed, `null` when it did not (or it is gone).
   */
  async applyAddressVerdict(id: string, verdict: ProfileAddressVerdict): Promise<ServerConfig | null> {
    const servers = await this.getServers()
    const current = servers.find((s) => s.id === id)
    if (current === undefined) return null
    const { addressDead: _flag, ...clean } = current
    let next: ServerConfig
    if (verdict.kind === 'replace') next = { ...clean, serverUrl: verdict.serverUrl }
    else if (verdict.kind === 'dead') next = { ...clean, addressDead: true }
    else next = clean
    if (JSON.stringify(next) === JSON.stringify(current)) return null
    await this.kv.setItem(K_SERVERS, JSON.stringify(servers.map((s) => (s.id === id ? next : s))))
    if (verdict.kind === 'replace' && (await this.kv.getItem(K_LAST_URL)) === current.serverUrl) {
      await this.kv.setItem(K_LAST_URL, verdict.serverUrl)
    }
    return next
  }

  /** Make `id` the active server and stamp its `lastUsedAt`. */
  async setActive(id: string): Promise<void> {
    await this.kv.setItem(K_ACTIVE, id)
    const servers = await this.getServers()
    const stamp = this.now()
    const next = servers.map((s) => (s.id === id ? { ...s, lastUsedAt: stamp } : s))
    await this.kv.setItem(K_SERVERS, JSON.stringify(next))
  }

  async getActiveServerId(): Promise<string | null> {
    return this.kv.getItem(K_ACTIVE)
  }

  async getActiveServer(): Promise<ServerConfig | null> {
    const id = await this.kv.getItem(K_ACTIVE)
    if (!id) return null
    const servers = await this.getServers()
    return servers.find((s) => s.id === id) ?? null
  }

  /** The saved server whose URL is the same hub origin as `url`, if any. */
  async findServerByOrigin(url: string): Promise<ServerConfig | null> {
    const servers = await this.getServers()
    return servers.find((s) => sameHubOrigin(s.serverUrl, url)) ?? null
  }

  /**
   * Forget a server entirely: its entry, its token, its endpoint cache and its
   * pinned route. Removing the ACTIVE server leaves no server active.
   */
  async removeServer(id: string): Promise<void> {
    const servers = await this.getServers()
    const removed = servers.find((s) => s.id === id)
    await this.kv.setItem(K_SERVERS, JSON.stringify(servers.filter((s) => s.id !== id)))
    await this.secrets.removeItem(K_TOKEN(id))
    await this.secrets.removeItem(K_REFRESH(id))
    await this.kv.removeItem(K_ENDPOINTS(id))
    await this.kv.removeItem(K_PINNED_ROUTE(id))
    if ((await this.kv.getItem(K_ACTIVE)) === id) await this.kv.removeItem(K_ACTIVE)
    if (removed !== undefined && (await this.kv.getItem(K_LAST_URL)) === removed.serverUrl) {
      await this.kv.removeItem(K_LAST_URL)
    }
    await this.dropRetryKey(id)
  }

  /** Remember a sign-in ATTEMPT's URL (called on tap, before redirects). */
  async setLastServerUrl(url: string): Promise<void> {
    await this.kv.setItem(K_LAST_URL, url)
  }

  /**
   * The last server URL the operator used — survives sign-out (only the
   * token is dropped) so the login screen can prefill it instead of an
   * empty field. Priority: last explicit attempt → active server → the
   * most recently saved one.
   */
  async getLastServerUrl(): Promise<string | null> {
    const attempted = await this.kv.getItem(K_LAST_URL)
    if (attempted) return attempted
    const active = await this.getActiveServer()
    if (active) return active.serverUrl
    const servers = await this.getServers()
    const last = servers[servers.length - 1]
    return last?.serverUrl ?? null
  }

  /** The hub addresses carried over from the old desktop viewer; [] when none or unreadable. */
  async getMigratedHubUrls(): Promise<readonly string[]> {
    const raw = await this.kv.getItem(K_MIGRATED_HUBS)
    if (!raw) return []
    try {
      return narrowMigratedHubUrls(JSON.parse(raw))
    } catch {
      return []
    }
  }

  /** Adds carried-over addresses to the stored list (bounded, deduped) and returns the list now held. */
  async addMigratedHubUrls(urls: readonly string[]): Promise<readonly string[]> {
    const next = mergeMigratedHubUrls(await this.getMigratedHubUrls(), urls)
    await this.kv.setItem(K_MIGRATED_HUBS, JSON.stringify(next))
    return next
  }

  async getToken(serverId: string): Promise<string | null> {
    return this.secrets.getItem(K_TOKEN(serverId))
  }

  /**
   * Store a session. The refresh slot is written FIRST: a refresh rotates it
   * and the old one is dead, so a write that fails between the two must lose
   * the (short-lived, re-mintable) access token, never the rotation. `keep`
   * leaves the stored refresh token alone — a renewal that did not rotate it
   * must not wipe it; only `replace` and an explicit `clear` touch the slot.
   */
  async setSession(serverId: string, write: SessionWrite): Promise<void> {
    if (write.refresh.kind === 'replace') {
      await this.secrets.setItem(K_REFRESH(serverId), write.refresh.token)
    } else if (write.refresh.kind === 'clear') {
      await this.clearRefresh(serverId, write.refresh.reason)
    }
    await this.secrets.setItem(K_TOKEN(serverId), write.token)
  }

  /** Drop the refresh slot; says why, once, only when there was one. */
  private async clearRefresh(serverId: string, reason: RefreshClearReason): Promise<void> {
    const held = await this.secrets.getItem(K_REFRESH(serverId))
    if (held === null) return
    log.warn('session', 'Refresh token cleared', { reason, serverId })
    await this.secrets.removeItem(K_REFRESH(serverId))
  }

  async getRefreshToken(serverId: string): Promise<string | null> {
    return this.secrets.getItem(K_REFRESH(serverId))
  }

  /** Rejects when the slot could not be read: that is not an empty one. */
  async getRetryKey(serverId: string): Promise<string | null> {
    const { secrets } = this
    return secrets.readItem === undefined ? secrets.getItem(K_RETRY(serverId)) : secrets.readItem(K_RETRY(serverId))
  }

  async setRetryKey(serverId: string, value: string): Promise<void> {
    await this.secrets.setItem(K_RETRY(serverId), value)
  }

  async clearRetryKey(serverId: string): Promise<void> {
    await this.secrets.removeItem(K_RETRY(serverId))
  }

  async getRetryKeyMisses(serverId: string): Promise<string | null> {
    return this.kv.getItem(K_RETRY_MISSES(serverId))
  }

  async setRetryKeyMisses(serverId: string, value: string | null): Promise<void> {
    await (value === null ? this.kv.removeItem(K_RETRY_MISSES(serverId)) : this.kv.setItem(K_RETRY_MISSES(serverId), value))
  }

  /** Last when a session goes: a key that cannot be deleted is bound to a dead token, and holds nothing else up. */
  private async dropRetryKey(serverId: string): Promise<void> {
    try {
      await this.clearRetryKey(serverId)
    } catch (err) {
      log.warn('session', 'The retry key could not be deleted', { serverId, message: err instanceof Error ? err.message : String(err) })
    }
    try {
      await this.setRetryKeyMisses(serverId, null)
    } catch (err) {
      log.warn('session', 'The failed reads of the retry key could not be forgotten', { serverId, message: err instanceof Error ? err.message : String(err) })
    }
  }

  /** Copy a server's session aside so a revoke the hub could not answer yet can be retried after the removal. */
  async holdSession(server: ServerConfig): Promise<boolean> {
    const token = await this.secrets.getItem(K_TOKEN(server.id))
    if (token === null) return false
    // A renewal may have been under way, its answer lost: only the key it was sent with can repeat it.
    const retryKey = await this.getRetryKey(server.id).catch((err: unknown) => {
      log.warn('session', 'The retry key could not be kept with the held session', { message: err instanceof Error ? err.message : String(err) })
      return null
    })
    const held: HeldSession = {
      serverUrl: server.serverUrl,
      token,
      refreshToken: await this.secrets.getItem(K_REFRESH(server.id)),
      ...(retryKey === null ? {} : { retryKey }),
    }
    await this.secrets.setItem(K_HELD(server.id), JSON.stringify(held))
    return true
  }

  async getHeldSession(serverId: string): Promise<HeldSession | null> {
    const raw = await this.secrets.getItem(K_HELD(serverId))
    if (raw === null) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed !== 'object' || parsed === null) return null
      const serverUrl: unknown = Reflect.get(parsed, 'serverUrl')
      const token: unknown = Reflect.get(parsed, 'token')
      const refreshToken: unknown = Reflect.get(parsed, 'refreshToken')
      if (typeof serverUrl !== 'string' || typeof token !== 'string') return null
      const retryKey: unknown = Reflect.get(parsed, 'retryKey')
      return {
        serverUrl,
        token,
        refreshToken: typeof refreshToken === 'string' ? refreshToken : null,
        ...(typeof retryKey === 'string' ? { retryKey } : {}),
      }
    } catch {
      return null
    }
  }

  async putHeldSession(serverId: string, held: HeldSession): Promise<void> {
    await this.secrets.setItem(K_HELD(serverId), JSON.stringify(held))
  }

  async dropHeldSession(serverId: string): Promise<void> {
    await this.secrets.removeItem(K_HELD(serverId))
  }

  /** Sign out of ONE server: its tokens go, every other server keeps its own. */
  async clearToken(serverId: string, reason: RefreshClearReason): Promise<void> {
    await this.secrets.removeItem(K_TOKEN(serverId))
    await this.clearRefresh(serverId, reason)
    await this.dropRetryKey(serverId)
  }

  /**
   * One-time move of the pre-switcher global `v2.token` into the active
   * server's slot. Idempotent: once the legacy key is gone this is a no-op.
   *
   * The slot is written BEFORE the legacy key is deleted, so a failed secure
   * write leaves the legacy token in place for the next boot to retry. A slot
   * that already holds a token wins (it is newer than any legacy one), and a
   * legacy token with no active server belongs to nobody and is dropped.
   */
  async migrateLegacyToken(): Promise<LegacyTokenMigration> {
    const legacy = await this.kv.getItem(K_LEGACY_TOKEN)
    if (legacy === null) return 'none'
    const activeId = await this.kv.getItem(K_ACTIVE)
    if (!activeId || legacy.length === 0) {
      await this.kv.removeItem(K_LEGACY_TOKEN)
      return 'dropped'
    }
    const existing = await this.secrets.getItem(K_TOKEN(activeId))
    if (existing === null) await this.secrets.setItem(K_TOKEN(activeId), legacy)
    await this.kv.removeItem(K_LEGACY_TOKEN)
    return existing === null ? 'migrated' : 'dropped'
  }

  /** Last-known hub connection endpoints for a server (LAN-first candidates).
   *  Empty array when none cached or the payload is unreadable. */
  async getEndpoints(serverId: string): Promise<DiscoveredEndpoint[]> {
    const raw = await this.kv.getItem(K_ENDPOINTS(serverId))
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? (parsed as DiscoveredEndpoint[]) : []
    } catch {
      return []
    }
  }

  /** Persist the freshly-probed hub endpoints for a server. */
  async setEndpoints(serverId: string, endpoints: readonly DiscoveredEndpoint[]): Promise<void> {
    await this.kv.setItem(K_ENDPOINTS(serverId), JSON.stringify(endpoints))
  }

  /** Operator-forced route for this hub; `null` means automatic (race). */
  async getPinnedRouteUrl(serverId: string): Promise<string | null> {
    const raw = await this.kv.getItem(K_PINNED_ROUTE(serverId))
    return raw && raw.length > 0 ? raw : null
  }

  async setPinnedRouteUrl(serverId: string, url: string | null): Promise<void> {
    if (url === null || url === '') {
      await this.kv.removeItem(K_PINNED_ROUTE(serverId))
      return
    }
    await this.kv.setItem(K_PINNED_ROUTE(serverId), url)
  }
}

function isServerConfig(value: unknown): value is ServerConfig {
  if (value === null || typeof value !== 'object') return false
  return (
    'id' in value &&
    typeof value.id === 'string' &&
    'label' in value &&
    typeof value.label === 'string' &&
    'serverUrl' in value &&
    typeof value.serverUrl === 'string'
  )
}
