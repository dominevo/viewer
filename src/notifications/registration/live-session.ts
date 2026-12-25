/**
 * Hands native code what it needs to answer a Live Activity start push without React Native (planning#1596): where the
 * relay is and which registration and App Attest key are this phone's. None of it is a credential.
 */
import type { PushKeyHub, LiveRelaySession } from 'dominevo-push-kit'

export interface LiveSessionDeps {
  /** False on every binary that cannot show a Live Activity: nothing is asked of the hub then. */
  supported(): Promise<boolean>
  registration(hubKey: string): Promise<Readonly<{ relayDeviceId?: string; appAttestKeyId?: string }> | null>
  /** The relay the hub names, or null when it names none. */
  relayBaseUrl(): Promise<string | null>
  /** The slot the registration lives in: `null` is the legacy one. */
  slotOf(hubKey: string): Promise<PushKeyHub>
  write(slot: PushKeyHub, session: LiveRelaySession): Promise<void>
}

/** Answers whether a session was handed over. */
export async function handOverLiveSession(hubKey: string, deps: LiveSessionDeps): Promise<boolean> {
  if (!(await deps.supported())) return false
  const registration = await deps.registration(hubKey)
  const relayDeviceId = registration?.relayDeviceId
  const appAttestKeyId = registration?.appAttestKeyId
  if (relayDeviceId === undefined || appAttestKeyId === undefined) return false
  const baseUrl = await deps.relayBaseUrl()
  if (baseUrl === null) return false
  await deps.write(await deps.slotOf(hubKey), { baseUrl, relayDeviceId, appAttestKeyId })
  return true
}
