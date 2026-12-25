/**
 * The public addresses of each hub that answered as a Dominevo hub, on disk (planning#1317): an upload by iOS may wait
 * for a network, so it can go to an address that does not answer now, but never to one that never did.
 *
 * Only what the probe of `direct-report.ts` saw counts, which follows no redirect. Forgotten when the hub does not have
 * the address any more, and when the person leaves the hub or removes it. Addresses only, no secret.
 */
import { createHubDocument } from './hub-document.js'

export const PROVEN_ADDRESS_STORAGE_KEY = 'dominevo.v2.personal-device.proven-address'

export interface ProvenAddresses {
  /** The hub has these addresses now: any other one is forgotten. */
  keepOnly(serverId: string, urls: readonly string[]): Promise<void>
  /** `wanted` is asked when it is written: nothing is noted about a hub that was left. */
  note(serverId: string, url: string, wanted: () => boolean): Promise<void>
  /** Rejects when the phone cannot say. */
  has(serverId: string, url: string): Promise<boolean>
}

const NONE: readonly string[] = []

function parseUrls(raw: unknown): readonly string[] {
  return Array.isArray(raw) ? raw.filter((url: unknown): url is string => typeof url === 'string') : NONE
}

const document = createHubDocument<readonly string[]>(PROVEN_ADDRESS_STORAGE_KEY, parseUrls)

export const provenAddresses: ProvenAddresses = {
  async keepOnly(serverId, urls) {
    await document.update(serverId, (known) => (known.every((url) => urls.includes(url)) ? known : known.filter((url) => urls.includes(url))))
  },
  async note(serverId, url, wanted) {
    await document.update(serverId, (known) => (known.includes(url) || !wanted() ? known : [...known, url]))
  },
  has: async (serverId, url) => (await document.read(serverId)).includes(url),
}

export function forgetProvenAddresses(serverId: string): Promise<void> {
  return document.clear(serverId, NONE)
}
