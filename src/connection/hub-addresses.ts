/**
 * hub-addresses — the addresses a hub answers on, as the chips the login picker offers (planning#1231).
 *
 * Two sources: a hub found on the LAN announces them over mDNS (`DiscoveredHub`), and a hub whose
 * address was TYPED answers the public `auth.getHubAddresses` query. Both become one `HubAddresses`,
 * then one list of chips: LAN https, LAN http, Public, and the further public origins folded behind
 * "+N". Which chip is selected by default is the rule `chooseHubUrl` always used (the first that
 * ANSWERED, in priority order; the https origin when none did), shared through `firstAnswered`.
 *
 * Pure of React and react-native. The answer of a hub is parsed at the boundary: an older hub has no
 * such procedure, and anything that is not the documented shape is "no addresses", never a guess.
 */
import { z } from 'zod'

import type { FetchLike } from '../auth/hub-auth-wire.js'
import { parseAnnouncedOrigin, type DiscoveredHub } from './hub-discovery-model.js'
import { isMixedContentUrl } from './endpoint-discovery.js'

export type AddressKind = 'lanHttps' | 'lanHttp' | 'public'

export interface AddressChip {
  readonly kind: AddressKind
  readonly url: string
}

/** What a hub is reachable at, by role. */
export interface HubAddresses {
  readonly lanHttps: string | null
  readonly lanHttp: string | null
  /** The public origins, the main one first. */
  readonly publicUrls: readonly string[]
}

/** Which way an address answered: `tls` is a refusal for a certificate the device does not trust. */
export type Reach = 'unknown' | 'ok' | 'fail' | 'tls'

export function addressesOfDiscovered(hub: Pick<DiscoveredHub, 'url' | 'httpUrl' | 'publicUrls'>): HubAddresses {
  return { lanHttps: hub.url, lanHttp: hub.httpUrl, publicUrls: hub.publicUrls }
}

export interface AddressChips {
  /** LAN https, LAN http and the main public origin, in this order, when present. */
  readonly main: readonly AddressChip[]
  /** The public origins beyond the first: the "+N" chip unfolds them. */
  readonly more: readonly AddressChip[]
}

/** Chips of a hub's addresses; an address an https page may not load (mixed content) is left out. */
export function addressChips(addresses: HubAddresses, pageProtocol: string | null): AddressChips {
  const seen = new Set<string>()
  const keep = (kind: AddressKind, url: string | null): AddressChip | null => {
    if (url === null || seen.has(url) || isMixedContentUrl(url, pageProtocol)) return null
    seen.add(url)
    return { kind, url }
  }
  const [firstPublic, ...otherPublic] = addresses.publicUrls
  const main = [keep('lanHttps', addresses.lanHttps), keep('lanHttp', addresses.lanHttp), keep('public', firstPublic ?? null)]
  return {
    main: main.filter((c): c is AddressChip => c !== null),
    more: otherPublic.map((u) => keep('public', u)).filter((c): c is AddressChip => c !== null),
  }
}

/** Every chip, main then folded, in the order they are tried. */
export function allChips(chips: AddressChips): readonly AddressChip[] {
  return [...chips.main, ...chips.more]
}

/**
 * The address to sign in at: the first of `urls` (priority order) that answered, else `fallback`.
 * `chooseHubUrl` and the picker's default selection are both this rule.
 */
export function firstAnswered(urls: readonly string[], answered: (url: string) => boolean, fallback: string): string {
  return urls.find(answered) ?? fallback
}

/** The chip selected when the operator has not chosen: what `chooseHubUrl` would pick, from what is known so far. */
export function defaultChipUrl(chips: AddressChips, reach: Readonly<Record<string, Reach>>, fallback: string): string {
  const urls = allChips(chips).map((c) => c.url)
  return firstAnswered(urls, (u) => reach[u] === 'ok', urls.includes(fallback) ? fallback : (urls[0] ?? fallback))
}

/** The selected chip url: the operator's choice while it is still offered, else the default. */
export function selectedChipUrl(chips: AddressChips, reach: Readonly<Record<string, Reach>>, chosen: string | undefined, fallback: string): string {
  if (chosen !== undefined && allChips(chips).some((c) => c.url === chosen)) return chosen
  return defaultChipUrl(chips, reach, fallback)
}

// ── The typed hub: `auth.getHubAddresses` ───────────────────────────────────

const WireSchema = z.object({ result: z.object({ data: z.object({ json: z.unknown() }) }) })

export interface HubAddressesAnswer {
  readonly hubId: string | null
  readonly version: string | null
  readonly addresses: HubAddresses
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

/**
 * The hub's answer as an address set, or `null` when it is not the documented shape or names no
 * address at all. Origins are re-parsed (`http:`/`https:`, no path, no credentials): a value that
 * is not one is dropped, not repaired.
 */
export function parseHubAddresses(raw: unknown): HubAddressesAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r: Record<string, unknown> = { ...raw }
  const origin = (v: unknown): string | null => parseAnnouncedOrigin(text(v))
  const lanHttps = origin(r.lanHttps)
  const lanHttp = origin(r.lanHttp)
  const others = Array.isArray(r.publicOthers) ? r.publicOthers.map(origin) : []
  const publicUrls: string[] = []
  for (const u of [origin(r.public), ...others]) {
    if (u !== null && !publicUrls.includes(u)) publicUrls.push(u)
  }
  if (lanHttps === null && lanHttp === null && publicUrls.length === 0) return null
  return { hubId: text(r.hubId), version: text(r.version), addresses: { lanHttps, lanHttp, publicUrls } }
}

/** Ask the hub (public query). `null` for an older hub without the procedure, offline, or an unreadable answer. */
/** A hub that hangs must leave no request pending behind the field. */
export const HUB_ADDRESSES_TIMEOUT_MS = 4000

export async function fetchHubAddresses(serverUrl: string, fetchFn: FetchLike = fetch): Promise<HubAddressesAnswer | null> {
  try {
    const response = await fetchFn(`${serverUrl.replace(/\/+$/, '')}/trpc/auth.getHubAddresses`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(HUB_ADDRESSES_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const envelope = WireSchema.safeParse(await response.json())
    return envelope.success ? parseHubAddresses(envelope.data.result.data.json) : null
  } catch {
    return null
  }
}
