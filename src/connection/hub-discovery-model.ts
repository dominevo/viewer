/**
 * Hubs found on the LAN over mDNS — the pure half.
 *
 * The hub advertises ONE `_dominevo._tcp` service for its HTTPS endpoint; its
 * TXT record carries `nodeId`, `version`, `role` (= `hub`), `url` (the hub's
 * internal https address) and `hubId`, nothing secret. Finding a hub grants
 * nothing: the operator still signs in. The server's CLI parser
 * (`hub-candidates.ts`) is the reference for what is kept.
 *
 * Pure, no React, no react-native, no native module — specs import it directly.
 * The browse itself is `hub-discovery.native.ts`, behind the `HubBrowser` seam.
 */
import { parseHubOrigin } from './hub-origin.js'

/** How the service is browsed: `_dominevo._tcp.local`. */
export const HUB_MDNS_SERVICE_TYPE = 'dominevo'
export const HUB_MDNS_PROTOCOL = 'tcp'
/** What the two above spell together; the drift spec pins it to the server's query name. */
export const HUB_MDNS_QUERY_NAME = `_${HUB_MDNS_SERVICE_TYPE}._${HUB_MDNS_PROTOCOL}.local`
/** TXT keys of the advertisement. */
export const HUB_MDNS_TXT_KEYS = {
  nodeId: 'nodeId',
  version: 'version',
  role: 'role',
  url: 'url',
  hubId: 'hubId',
  /** The LAN http origin (`:4480`); omitted when LAN HTTP is off. */
  httpUrl: 'httpUrl',
  /** The publicEndpoint origin; omitted when it is a LAN host or equals `url`. */
  publicUrl: 'publicUrl',
  /** Other public origins, comma-joined with no spaces; omitted when empty. */
  publicUrls: 'publicUrls',
} as const
export const HUB_MDNS_ROLE = 'hub'
export const HUB_ID_PATTERN = /^hub-[0-9a-f]{16}$/

/** A search is bounded: the hub answers within a second or two on a LAN. */
export const HUB_BROWSE_TIMEOUT_MS = 6_000

/** One resolved service as the native module reports it. */
export interface MdnsService {
  readonly name: string
  readonly host: string
  readonly port: number
  readonly addresses: readonly string[]
  readonly txt: Readonly<Record<string, string>>
}

/** One hub worth suggesting. */
export interface DiscoveredHub {
  /** Dedupe key: the announced hub id, else the address. */
  readonly key: string
  readonly hubId: string | null
  readonly nodeId: string | null
  readonly version: string | null
  /** `https://host[:port]` — what fills the address field. */
  readonly url: string
  /** The LAN http origin the hub also serves, or `null` (LAN HTTP off, or an old hub). */
  readonly httpUrl: string | null
  /** Every public origin the hub announced, `publicUrl` first. */
  readonly publicUrls: readonly string[]
  /** What the row calls it: the service name, else the hub id, else the host. */
  readonly name: string
}

export type HubSearchStatus = 'searching' | 'done' | 'failed' | 'unsupported'

export interface HubSearchState {
  readonly status: HubSearchStatus
  readonly hubs: readonly DiscoveredHub[]
}

export const INITIAL_HUB_SEARCH: HubSearchState = { status: 'searching', hubs: [] }
export const UNSUPPORTED_HUB_SEARCH: HubSearchState = { status: 'unsupported', hubs: [] }

/** Browses until `stop`; every resolved service goes to `onService`. */
export interface HubBrowser {
  readonly start: (handlers: {
    readonly onService: (service: MdnsService) => void
    readonly onError: (error: Error) => void
    /** A browse that ends by itself (a one-shot answer) says so; a streaming browse leaves it to the timeout. */
    readonly onDone?: () => void
  }) => void
  readonly stop: () => void
}

function txtValue(service: MdnsService, key: string): string | null {
  const value = service.txt[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function hostOrigin(service: MdnsService): string | null {
  const address = service.addresses.find((a) => !a.includes(':')) ?? null
  const host = address ?? service.host.replace(/\.$/, '')
  if (host.length === 0 || !Number.isInteger(service.port) || service.port <= 0) return null
  return parseHubOrigin(`https://${host}${service.port === 443 ? '' : `:${service.port}`}`)
}

/** The service react-native-zeroconf's local-network probe advertises from this phone. */
const PHONE_OWN_SERVICE = /^rnzeroconf-/i

/** An `http:` or `https:` origin with no credentials, path, query or fragment; else `null`. */
export function parseAnnouncedOrigin(raw: string | null): string | null {
  if (raw === null) return null
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username !== '' || url.password !== '' || url.hostname === '') return null
    if (url.search !== '' || url.hash !== '' || (url.pathname !== '/' && url.pathname !== '')) return null
    return url.origin
  } catch {
    return null
  }
}

/**
 * The addresses of a hub in the order they are tried: its https internal
 * origin, the LAN http twin, the public endpoint, then the other public
 * origins. Duplicates dropped.
 */
export function hubCandidateUrls(hub: Pick<DiscoveredHub, 'url' | 'httpUrl' | 'publicUrls'>): string[] {
  const out: string[] = []
  for (const u of [hub.url, hub.httpUrl, ...hub.publicUrls]) {
    if (u !== null && !out.includes(u)) out.push(u)
  }
  return out
}

function announcedPublicUrls(service: MdnsService): readonly string[] {
  const single = parseAnnouncedOrigin(txtValue(service, HUB_MDNS_TXT_KEYS.publicUrl))
  const many = (txtValue(service, HUB_MDNS_TXT_KEYS.publicUrls) ?? '')
    .split(',')
    .map((u) => parseAnnouncedOrigin(u))
  const out: string[] = []
  for (const u of [single, ...many]) {
    if (u !== null && !out.includes(u)) out.push(u)
  }
  return out
}

/** The hub a service announces, or `null` when it is not a hub we can offer. */
export function parseHubService(service: MdnsService): DiscoveredHub | null {
  // A hub announces `role=hub` and a `hubId` (header above). A service with
  // neither is not a hub: on iOS the phone's own local-network probe
  // advertises `rnzeroconf-<uuid>` on this service type and the scan resolves it.
  if (PHONE_OWN_SERVICE.test(service.name.trim())) return null
  const role = txtValue(service, HUB_MDNS_TXT_KEYS.role)
  if (role !== null && role !== HUB_MDNS_ROLE) return null
  const announced = txtValue(service, HUB_MDNS_TXT_KEYS.hubId)
  const hubId = announced !== null && HUB_ID_PATTERN.test(announced) ? announced : null
  if (role !== HUB_MDNS_ROLE && hubId === null) return null
  const txtUrl = txtValue(service, HUB_MDNS_TXT_KEYS.url)
  const url = (txtUrl !== null ? parseHubOrigin(txtUrl) : null) ?? hostOrigin(service)
  if (url === null) return null
  return {
    key: hubId ?? url,
    hubId,
    nodeId: txtValue(service, HUB_MDNS_TXT_KEYS.nodeId),
    version: txtValue(service, HUB_MDNS_TXT_KEYS.version),
    url,
    httpUrl: parseAnnouncedOrigin(txtValue(service, HUB_MDNS_TXT_KEYS.httpUrl)),
    publicUrls: announcedPublicUrls(service),
    name: service.name.trim() || hubId || new URL(url).host,
  }
}

/** Adds a hub, one row per `key`: a repeat keeps the first row's place and fills what it lacked. */
export function mergeHub(hubs: readonly DiscoveredHub[], hub: DiscoveredHub): readonly DiscoveredHub[] {
  const at = hubs.findIndex((h) => h.key === hub.key)
  if (at === -1) return [...hubs, hub]
  const prev = hubs[at]
  if (prev === undefined) return hubs
  const merged: DiscoveredHub = {
    ...prev,
    nodeId: prev.nodeId ?? hub.nodeId,
    version: prev.version ?? hub.version,
    httpUrl: prev.httpUrl ?? hub.httpUrl,
    publicUrls: prev.publicUrls.length > 0 ? prev.publicUrls : hub.publicUrls,
  }
  return hubs.map((h, i) => (i === at ? merged : h))
}

/** The state after one resolved service. */
export function withService(state: HubSearchState, service: MdnsService): HubSearchState {
  const hub = parseHubService(service)
  return hub === null ? state : { ...state, hubs: mergeHub(state.hubs, hub) }
}

/** The second line of a row: the address, then the version when it is known. */
export function hubSuggestionDetail(hub: DiscoveredHub): string {
  const host = new URL(hub.url).host
  return hub.version === null ? host : `${host} · v${hub.version}`
}
