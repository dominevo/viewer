/**
 * hub-reach — which of a discovered hub's announced addresses to use (#811).
 *
 * A hub found over mDNS announces its https internal origin, the LAN http twin
 * and its public origins (`hub-discovery-model.ts`). The https LAN address is
 * the preferred one, but a phone that does not trust the hub's CA refuses it
 * (-1202 on iOS) while `http://<ip>:4480` answers. So the addresses are raced
 * through the SAME prober the connection race uses (`raceCandidates`, whose
 * secure-twin rule keeps a `tls-untrusted` https from blocking the others) and
 * the first one that ANSWERED, in priority order, is chosen.
 *
 * Pure of React and react-native: the I/O is the injected `CandidateProbeDeps`.
 */
import { raceCandidates, type CandidateProbeDeps } from './candidate-probe.js'
import { hubCandidateUrls, type DiscoveredHub } from './hub-discovery-model.js'
import { isMixedContentUrl } from './endpoint-discovery.js'
import { originOf } from './hub-origin.js'
import { firstAnswered } from './hub-addresses.js'

/** Each probe is bounded: a LAN answers in tens of ms, a dead address must not stall the pick. */
export const HUB_PICK_TIMEOUT_MS = 1500

/**
 * The address to sign in at for a hub the operator picked. Falls back to the
 * hub's https `url` when nothing answered (the sign-in then reports the real
 * failure, as it did before).
 */
export async function chooseHubUrl(
  hub: DiscoveredHub,
  pageProtocol: string | null,
  deps: CandidateProbeDeps,
  timeoutMs: number = HUB_PICK_TIMEOUT_MS,
): Promise<string> {
  const urls = hubCandidateUrls(hub).filter((u) => !isMixedContentUrl(u, pageProtocol))
  if (urls.length <= 1) return urls[0] ?? hub.url
  const outcome = await raceCandidates(urls, timeoutMs, deps)
  // Priority order, not speed: the https LAN first, the http twin next.
  return firstAnswered(urls, (u) => outcome.results.some((r) => r.ok && r.url === u), hub.url)
}

/**
 * The announced http twin of an address the operator TYPED, when it failed and
 * names a hub we discovered: an `https` address equal to a found hub's `url`
 * (that hub carries a hub id) falls back to that same hub's `httpUrl`.
 */
export function announcedHttpTwin(
  typedUrl: string,
  hubs: readonly DiscoveredHub[],
  pageProtocol: string | null,
): string | null {
  const typed = originOf(typedUrl)
  if (typed === null || !typed.startsWith('https://')) return null
  const hub = hubs.find((h) => h.hubId !== null && originOf(h.url) === typed)
  const twin = hub?.httpUrl ?? null
  return twin !== null && !isMixedContentUrl(twin, pageProtocol) ? twin : null
}
