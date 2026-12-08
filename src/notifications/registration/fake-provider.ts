import type {
  PushRegisterResult,
  PushRegistrationFailure,
  PushRegistrationProvider,
  PushRegistrationRequest,
  PushUnregisterResult,
} from './provider.js'

/** Deterministic provider for specs and the dev-only switch. It never leaves the process. */
export class FakeRegistrationProvider implements PushRegistrationProvider {
  readonly registered: PushRegistrationRequest[] = []
  readonly unregistered: string[] = []
  private failure: PushRegistrationFailure | null = null
  private counter = 0

  failNextWith(failure: PushRegistrationFailure | null): void {
    this.failure = failure
  }

  async register(request: PushRegistrationRequest): Promise<PushRegisterResult> {
    this.registered.push(request)
    if (this.failure !== null) return this.failure
    this.counter += 1
    return {
      ok: true,
      registration: {
        deviceId: `fake-device-${this.counter}`,
        privateKey: `fake-private-key-${this.counter}`,
        apiBaseUrl: 'https://fake.invalid',
        accessToken: `fake-token-${this.counter}`,
      },
    }
  }

  async unregister(deviceId: string): Promise<PushUnregisterResult> {
    this.unregistered.push(deviceId)
    return this.failure ?? { ok: true }
  }
}
