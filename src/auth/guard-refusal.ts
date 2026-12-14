/**
 * guard-refusal — a refusal signs the user out only when the refusing address is the hub (planning#1223).
 *
 * A saved address can go stale and be taken by another device; its 401 would read as "the hub ended this session"
 * and drop the stored tokens. So one rule for every renewal (the launch, the timer, the 401 handler, a saved
 * server): on `refused`, ask the refusing address who it is (`probeIdentity`: the release identity, or a strict
 * `/health` on an older hub). Not the hub: the outcome is `failed`, which is transient, and the session is kept.
 * Only a refusal pays the extra probe; a renewal that succeeds costs nothing. A foreign host may still have SEEN the
 * token on the active path (the renewal went to the connected address); the saved-server path avoids even that by
 * renewing only at verified addresses (`renew-across-candidates.ts`).
 */
import type { RenewInput, RenewOutcome } from './refresh-session.js'

/** Same bound as the reachability probe. */
export const REFUSAL_PROBE_TIMEOUT_MS = 1500

export type VerifyHub = (serverUrl: string) => Promise<boolean>

export function guardRefusal(
  renew: (input: RenewInput) => Promise<RenewOutcome>,
  verifyHub: VerifyHub,
): (input: RenewInput) => Promise<RenewOutcome> {
  return async (input) => {
    const outcome = await renew(input)
    if (outcome.status !== 'refused') return outcome
    if (await verifyHub(input.serverUrl)) return outcome
    return { status: 'failed', message: 'the refusing address is not the hub' } // i18n-ok: logged diagnostic, never shown
  }
}
