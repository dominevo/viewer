/**
 * profile-address — keep a saved server profile's public address true.
 *
 * A profile stores the URL the operator typed. When that domain goes away (an
 * old tunnel hostname that now answers 404) the app keeps working through the
 * LAN endpoints, and nothing ever told the profile — so everything that read
 * the profile URL (the web grid embed, share links) kept dialling a dead
 * origin. The hub, reached through ANY working route, announces its current
 * addresses; this module judges the profile's URL against them.
 *
 * The hub reached is the profile's own hub by construction: the session is
 * authenticated with that profile's credentials, so a match by the announced
 * hub id would be redundant — the hub does not expose its id over tRPC, only
 * on mDNS.
 *
 * Pure, no React, no react-native — specs import it directly.
 */
import type { CandidateProbeResult } from './candidate-probe.js'
import type { DiscoveredEndpoint } from './endpoint-discovery.js'
import { originOf } from './hub-origin.js'
import { classifyHost } from './route-channel.js'

/** What the hub's announcement says about a profile's address. */
export type ProfileAddressVerdict =
  /** Answers, is announced, is a LAN address, or was not asked: leave it. */
  | { readonly kind: 'keep' }
  /** Dead, and the hub announces its current public address: adopt it. */
  | { readonly kind: 'replace'; readonly serverUrl: string }
  /** Dead and not re-announced: nothing to adopt, the profile is flagged. */
  | { readonly kind: 'dead' }

export interface ProfileAddressInput {
  /** The profile's URL as saved. */
  readonly serverUrl: string
  /** What the race measured for exactly that URL, or `null` when it was not raced. */
  readonly probe: CandidateProbeResult | null
  /** Another route answered, so the hub is reachable and the announcement is current. */
  readonly reachedElsewhere: boolean
  /** What the hub announces right now. */
  readonly announced: readonly DiscoveredEndpoint[]
}

function isPublicAnnouncement(e: DiscoveredEndpoint): boolean {
  if (e.kind !== 'public') return false
  try {
    return classifyHost(new URL(e.baseUrl).hostname) === 'public'
  } catch {
    return false
  }
}

/** Is the profile URL a public hostname (not an IP on a private network)? */
export function isPublicProfileUrl(serverUrl: string): boolean {
  try {
    return classifyHost(new URL(serverUrl.trim()).hostname) === 'public'
  } catch {
    return false
  }
}

/**
 * Judge a profile's address. Conservative on purpose: only a PUBLIC profile URL
 * that was actually probed and failed, while the hub answered elsewhere, is
 * ever touched — a LAN profile URL that fails merely means the phone is away
 * from home.
 */
export function judgeProfileAddress(input: ProfileAddressInput): ProfileAddressVerdict {
  const { serverUrl, probe, reachedElsewhere, announced } = input
  if (probe === null || probe.ok || !reachedElsewhere) return { kind: 'keep' }
  if (!isPublicProfileUrl(serverUrl)) return { kind: 'keep' }
  const own = originOf(serverUrl)
  // Re-announced: the hub still claims it, so a failed probe is an outage, not
  // a moved domain.
  if (announced.some((e) => originOf(e.baseUrl) === own)) return { kind: 'keep' }
  const current = announced
    .filter(isPublicAnnouncement)
    .slice()
    .sort((a, b) => a.priority - b.priority)[0]
  if (current === undefined) return { kind: 'dead' }
  const next = originOf(current.baseUrl)
  return next === null ? { kind: 'dead' } : { kind: 'replace', serverUrl: next }
}
