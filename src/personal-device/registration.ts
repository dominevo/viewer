/**
 * This phone's record at the hub — made once, reused by the push registration, adopted after a reinstall.
 *
 * There is ONE device record per (installation, user): `register` is idempotent, and the push path
 * (`notifications/registration`) calls the very same `register` with the same installation id, so the name the
 * operator confirmed here is the name push keeps. Nothing here creates a second record.
 */
import type { HubPersonalDeviceInput, HubPushResult } from '../notifications/registration/hub-push-calls.js'
import type { PersonalDeviceIdentity } from '../notifications/registration/hub-relay-provider.js'
import type { OwnDevice, PersonalDeviceHubApi, PersonalHubResult } from './hub-calls.js'

export interface RegistrationDeps {
  readonly hub: PersonalDeviceHubApi
  /** The same `register` call the push path uses. */
  readonly ensureDevice: (input: HubPersonalDeviceInput) => Promise<HubPushResult<number>>
  readonly identity: PersonalDeviceIdentity
}

export interface DeviceSummaryForSetup {
  readonly name: string
  readonly kind: HubPersonalDeviceInput['kind']
  readonly model: string
  readonly osName: string
  readonly osVersion: string
  readonly appVersion: string
}

/** What will be sent, shown before the operator confirms: the same facts `register` carries, nothing more. */
export function describeThisDevice(identity: PersonalDeviceIdentity, name: string): DeviceSummaryForSetup {
  return { name, ...identity.describe() }
}

export type RegisterOutcome =
  | { readonly kind: 'registered'; readonly deviceId: number }
  | { readonly kind: 'failed'; readonly reason: string }

/** Register under the confirmed name; answers the existing record's id when this installation already has one. */
export async function registerThisDevice(deps: RegistrationDeps, name: string): Promise<RegisterOutcome> {
  const installationId = await deps.identity.installationId()
  const result = await deps.ensureDevice({ installationId, ...deps.identity.describe(), name: name.trim() })
  return result.ok ? { kind: 'registered', deviceId: result.value } : { kind: 'failed', reason: result.reason }
}

export type OwnDevicesOutcome =
  | { readonly kind: 'devices'; readonly devices: readonly OwnDevice[]; readonly current: OwnDevice | null }
  | { readonly kind: 'failed'; readonly reason: string }

/**
 * The user's own devices at this hub, split into this installation's record (`current`, when it exists) and the
 * others — the ones a reinstall leaves behind and the user may take over.
 */
export async function listOwnDevices(deps: RegistrationDeps): Promise<OwnDevicesOutcome> {
  const installationId = await deps.identity.installationId()
  const result = await deps.hub.listMine()
  if (!result.ok) return { kind: 'failed', reason: result.reason }
  const current = result.value.find((d) => d.installationId === installationId) ?? null
  return { kind: 'devices', devices: result.value.filter((d) => d.installationId !== installationId), current }
}

/** Take over one of the user's own devices for this installation (after a reinstall). */
export async function adoptOwnDevice(deps: RegistrationDeps, deviceId: number): Promise<RegisterOutcome> {
  const installationId = await deps.identity.installationId()
  const result: PersonalHubResult<number> = await deps.hub.adopt(deviceId, installationId)
  return result.ok ? { kind: 'registered', deviceId: result.value } : { kind: 'failed', reason: result.reason }
}

/** Remove the device at the hub. Already gone counts as removed. */
export async function removeThisDevice(deps: RegistrationDeps, deviceId: number): Promise<RegisterOutcome | { readonly kind: 'removed' }> {
  const result = await deps.hub.unregister(deviceId)
  return result.ok ? { kind: 'removed' } : { kind: 'failed', reason: result.reason }
}
