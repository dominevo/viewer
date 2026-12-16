/**
 * The hub base the notification service extension calls (planning#1285). The extension only calls https, so
 * the base written for it is an https origin this phone trusts, whichever candidate won the live connection race.
 * Pure selection; the one network read (`auth.getHubAddresses`, public, so a non-admin phone has it too) is injected.
 */
import { fetchHubAddresses, type HubAddresses } from '../../connection/hub-addresses.js'

export interface ExtensionBaseInput {
  /** The base the live connection uses right now. */
  readonly current: string
  /** What the hub announces, or null when it did not answer / is an older hub. */
  readonly addresses: HubAddresses | null
}

function isHttps(url: string): boolean {
  return url.startsWith('https://')
}

function sameOrigin(a: string, b: string): boolean {
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
}

/** The https base for the extensions, or null when none is known. */
export function pickExtensionBase(input: ExtensionBaseInput): string | null {
  const { current, addresses } = input
  // The hub's own LAN https carries a self-signed certificate the phone refuses: never the extension's base.
  const selfSigned = addresses?.lanHttps ?? null
  if (isHttps(current) && (selfSigned === null || !sameOrigin(current, selfSigned))) return current
  return addresses?.publicUrls.find(isHttps) ?? null
}

export interface ExtensionBaseDeps {
  readonly current: () => string | null
  readonly fetchAddresses?: (serverUrl: string) => Promise<{ readonly addresses: HubAddresses } | null>
}

/** Resolves the base from the live connection plus the hub's announced addresses; null when no https base is known. */
export async function resolveExtensionBase(deps: ExtensionBaseDeps): Promise<string | null> {
  const current = deps.current()
  if (current === null) return null
  const answer = await (deps.fetchAddresses ?? fetchHubAddresses)(current)
  return pickExtensionBase({ current, addresses: answer?.addresses ?? null })
}
