/**
 * renew-across-candidates — renew a saved server's session at the addresses it is known by.
 *
 * A server that is not the active one is renewed without a live route, so it used to be asked at its saved
 * `serverUrl` alone: a hub reachable only through another cached address (the LAN twin, the public tunnel) read as a
 * failed renewal. The addresses are tried in order, one at a time (a renewal rotates the refresh token, so two in
 * flight would race it), and the first answer that is not a transient `failed` settles it. The caller passes only
 * addresses already verified as the hub (`server-reachability.ts`): the refresh token is never sent to an unverified
 * host, so a `refused` here is the hub speaking and a foreign host cannot sign the server out.
 */
import type { RenewOutcome } from './refresh-session.js'

export async function renewAcrossCandidates(
  verifiedCandidates: readonly string[],
  renewAt: (serverUrl: string) => Promise<RenewOutcome>,
): Promise<RenewOutcome> {
  let last: RenewOutcome = { status: 'failed', message: 'no address to renew at' } // i18n-ok: logged diagnostic, never shown
  for (const url of verifiedCandidates) {
    last = await renewAt(url)
    if (last.status !== 'failed') return last
  }
  return last
}
