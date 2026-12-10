/**
 * Removing a saved server revokes this phone there (planning#1118, decision 4): the push registration and the
 * device record at that hub, the hub's key slot and registration on the phone. Nothing of any other hub moves.
 *
 * The registration goes on the SAME per-hub to-revoke queue the coordinator drains. That drain runs only for the
 * connected hub, and a removed hub is never connected again, so a removed hub's entries are drained here, with the
 * session the removal held aside (`ServerStore.holdSession`): once at removal, and again from every
 * `retryRemovedHubRevokes` (the coordinator's own trigger, every sync). The held session goes when the hub's
 * entries are gone.
 */
import type { HeldSession } from '../../connection/server-store.js'
import type { KeySlot, NativeRegistrationSink, RegistrationMetaStore, RevokeEntry } from './coordinator.js'
import type { PushRegistrationProvider } from './provider.js'
import { RELAY_ONLY_PREFIX } from './provider.js'
import type { RemovedHubSession } from './removed-hub-wire.js'

export interface HeldSessions {
  hold(hubKey: string): Promise<boolean>
  get(hubKey: string): Promise<HeldSession | null>
  put(hubKey: string, held: HeldSession): Promise<void>
  drop(hubKey: string): Promise<void>
}

export interface RemovedHubDeps {
  readonly meta: RegistrationMetaStore
  readonly native: NativeRegistrationSink
  readonly sessions: HeldSessions
  /** The saved hubs that remain AFTER the removal. */
  readonly remainingHubKeys: () => Promise<readonly string[]>
  /** The relay-backed provider and the device call, both bound to the held session. */
  readonly connect: (held: HeldSession, hubKey: string) => { readonly provider: PushRegistrationProvider; readonly session: RemovedHubSession }
  readonly onInfo?: (message: string, detail: unknown) => void
}

/** Phone side of the removal: queue the hub's registration, drop its meta, clear its native slot. */
async function forgetOnPhone(deps: RemovedHubDeps, hubKey: string): Promise<void> {
  const meta = await deps.meta.load(hubKey)
  if (meta !== null) {
    const queued = await deps.meta.loadToRevoke()
    if (!queued.some((entry) => entry.deviceId === meta.deviceId && entry.hubKey === hubKey)) {
      const { deviceId, relayDeviceId, appAttestKeyId } = meta
      await deps.meta.saveToRevoke([...queued, { deviceId, relayDeviceId, appAttestKeyId, hubKey }])
    }
    await deps.meta.remove(hubKey)
  }
  const perHub = await deps.native.keySlots()
  if (perHub) {
    const slots: KeySlot[] = [{ kind: 'hub', hubKey }]
    if (meta?.keySlot === 'legacy') slots.push({ kind: 'legacy' })
    for (const slot of slots) await deps.native.clear(slot)
  } else if ((await deps.remainingHubKeys()).length === 0) {
    // The one key of an older binary is shared by every hub: it goes only with the last of them.
    await deps.native.clear('all')
  }
}

function entriesOf(queue: readonly RevokeEntry[], hubKey: string): RevokeEntry[] {
  return queue.filter((entry) => entry.hubKey === hubKey)
}

/** Revokes a removed hub's queued entries; an unreachable hub keeps them (and the held session) for the next try. */
async function drainRemoved(deps: RemovedHubDeps, hubKey: string): Promise<void> {
  const mine = entriesOf(await deps.meta.loadToRevoke(), hubKey)
  if (mine.length === 0) {
    await deps.sessions.drop(hubKey)
    return
  }
  const held = await deps.sessions.get(hubKey)
  if (held === null) {
    // Nothing to authenticate with, ever: the entries cannot be revoked from here.
    deps.onInfo?.('removed hub has no held session, revoke entries dropped', mine.length)
    await settle(deps, hubKey, mine)
    return
  }
  const { provider, session } = deps.connect(held, hubKey)
  const done: RevokeEntry[] = []
  for (const entry of mine) {
    const pushed = await provider.unregister(entry)
    let final = pushed.ok || pushed.reason === 'rejected' || pushed.reason === 'unsupported'
    if (pushed.ok && !entry.deviceId.startsWith(RELAY_ONLY_PREFIX)) {
      const removed = await session.removeDevice(Number(entry.deviceId))
      final = removed.ok || removed.reason === 'rejected' || removed.reason === 'unsupported'
    }
    // `unauthorized` after a renewal attempt: the credential is dead for good, retrying changes nothing
    if (!final && pushed.ok === false && pushed.reason === 'unauthorized') final = true
    if (final) done.push(entry)
  }
  await settle(deps, hubKey, done)
}

async function settle(deps: RemovedHubDeps, hubKey: string, done: readonly RevokeEntry[]): Promise<void> {
  const queue = await deps.meta.loadToRevoke()
  const kept = queue.filter((entry) => !(entry.hubKey === hubKey && done.some((d) => d.deviceId === entry.deviceId)))
  if (kept.length !== queue.length) await deps.meta.saveToRevoke(kept)
  if (entriesOf(kept, hubKey).length === 0) await deps.sessions.drop(hubKey)
}

/**
 * Call BEFORE the server's tokens are deleted. Holds the session aside when something is owed at that hub, forgets
 * the hub on the phone, and tries the revoke once.
 */
export async function revokeOnRemove(deps: RemovedHubDeps, hubKey: string): Promise<void> {
  await forgetOnPhone(deps, hubKey)
  if (entriesOf(await deps.meta.loadToRevoke(), hubKey).length === 0) return
  await deps.sessions.hold(hubKey)
  await drainRemoved(deps, hubKey)
}

/** Retries every removed hub that still owes a revoke: the hubs on the queue that are no longer saved. */
export async function retryRemovedHubRevokes(deps: RemovedHubDeps, savedHubKeys: readonly string[]): Promise<void> {
  const owing = new Set<string>()
  for (const entry of await deps.meta.loadToRevoke()) {
    if (entry.hubKey !== undefined && !savedHubKeys.includes(entry.hubKey)) owing.add(entry.hubKey)
  }
  for (const hubKey of owing) await drainRemoved(deps, hubKey)
}
