import { FakeRegistrationProvider } from './fake-provider.js'
import type { PushRegistrationProvider } from './provider.js'

export interface ProviderSelectionOptions {
  readonly dev: boolean
  readonly fakeFlag: string | undefined
  /** The hub answers the push methods (`getPushRelayInfo` ...); an older hub does not. */
  readonly hubSupportsPush: boolean
  /** A real device, a binary with the module and the App Attest capability. */
  readonly appAttestSupported: boolean
  /** Builds the real provider; called only when both conditions hold. */
  readonly createHubRelayProvider: () => PushRegistrationProvider
}

/**
 * The provider in use. The real one needs the hub to expose the push methods AND App Attest on this device
 * (a simulator or an old binary has neither); otherwise there is none and the app stays "not registered", as
 * before. The fake is reachable only in a development build with the explicit flag, and wins there: a dev
 * build never attests (the relay takes production attestations only).
 */
export function selectRegistrationProvider(options: ProviderSelectionOptions): PushRegistrationProvider | null {
  if (options.dev && options.fakeFlag === '1') return new FakeRegistrationProvider()
  if (options.hubSupportsPush && options.appAttestSupported) return options.createHubRelayProvider()
  return null
}
