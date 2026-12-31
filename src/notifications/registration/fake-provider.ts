import type { LiveProtocol } from '../../store/device-settings-store.js'
import type {
  ExtensionCredential,
  PushCallTokenResult,
  PushWalkieTokens,
  PushRegisterResult,
  PushRegistrationFailure,
  PushRegistrationProvider,
  PushRegistrationRef,
  PushRegistrationRequest,
  PushUnregisterResult,
} from './provider.js'

export type FakeProviderCall = 'register' | 'updateToken' | 'rotateKey' | 'unregister' | 'confirmOwnership' | 'setCallToken' | 'setWalkieTokens' | 'setWidgetToken' | 'setWidgetPush' | 'setLiveProtocol'

/** Deterministic provider for specs and the dev-only switch. It never leaves the process. */
export class FakeRegistrationProvider implements PushRegistrationProvider {
  readonly registered: PushRegistrationRequest[] = []
  readonly tokenUpdates: Array<{ ref: PushRegistrationRef; apnsToken: string }> = []
  readonly keyRotations: Array<{ ref: PushRegistrationRef; publicKeyJwk: string; keyFingerprint: string }> = []
  readonly callTokens: Array<{ ref: PushRegistrationRef; voipToken: string | null }> = []
  readonly unregistered: PushRegistrationRef[] = []
  readonly confirmations: PushRegistrationRef[] = []
  /** Device ids this fake hub calls its own: every other id is refused when ownership is asked. */
  readonly ownedDeviceIds = new Set<string>()
  private failure: PushRegistrationFailure | null = null
  private failing: ReadonlySet<FakeProviderCall> | null = null
  private counter = 0
  /** When set, every registration gets this hub id (the hub hands the same personal device back). */
  fixedDeviceId: string | null = null
  /** The relay address answers name; null: a hub that names none. */
  relayBaseUrl: string | null = 'https://relay.fake.test'
  /** When set, every registration is answered with this freshly minted extension credential. */
  mintedCredential: ExtensionCredential | null = null

  /** Fails every call, or only the named ones; `null` clears it. */
  failNextWith(failure: PushRegistrationFailure | null, only?: readonly FakeProviderCall[]): void {
    this.failure = failure
    this.failing = only === undefined ? null : new Set(only)
  }

  private failureFor(call: FakeProviderCall): PushRegistrationFailure | null {
    if (this.failure === null) return null
    return this.failing === null || this.failing.has(call) ? this.failure : null
  }

  async register(request: PushRegistrationRequest): Promise<PushRegisterResult> {
    this.registered.push(request)
    const failure = this.failureFor('register')
    if (failure !== null) return failure
    this.counter += 1
    return {
      ok: true,
      registration: {
        deviceId: this.fixedDeviceId ?? `fake-device-${this.counter}`,
        keyFingerprint: request.keyFingerprint,
        relayDeviceId: `fake-relay-${this.counter}`,
        appAttestKeyId: `fake-attest-${this.counter}`,
        ...(this.relayBaseUrl === null ? {} : { relayBaseUrl: this.relayBaseUrl }),
        ...(this.mintedCredential === null ? {} : { extensionCredential: this.mintedCredential }),
      },
    }
  }

  async updateToken(ref: PushRegistrationRef, apnsToken: string): Promise<PushUnregisterResult> {
    this.tokenUpdates.push({ ref, apnsToken })
    return this.failureFor('updateToken') ?? { ok: true }
  }

  readonly widgetTokens: Array<{ ref: PushRegistrationRef; widgetToken: string | null }> = []
  readonly widgetFlags: Array<{ ref: PushRegistrationRef; enabled: boolean }> = []

  async setWidgetToken(ref: PushRegistrationRef, widgetToken: string | null): Promise<PushUnregisterResult> {
    this.widgetTokens.push({ ref, widgetToken })
    return this.failureFor('setWidgetToken') ?? { ok: true }
  }

  async setWidgetPush(ref: PushRegistrationRef, enabled: boolean): Promise<PushUnregisterResult> {
    this.widgetFlags.push({ ref, enabled })
    return this.failureFor('setWidgetPush') ?? { ok: true }
  }

  readonly liveProtocols: Array<{ ref: PushRegistrationRef; liveProtocol: LiveProtocol }> = []

  async setLiveProtocol(ref: PushRegistrationRef, liveProtocol: LiveProtocol): Promise<PushUnregisterResult> {
    this.liveProtocols.push({ ref, liveProtocol })
    const failure = this.failureFor('setLiveProtocol')
    if (failure !== null) return failure
    if (this.echoesLiveProtocol) this.heard = liveProtocol
    return { ok: true }
  }

  /** `false`: a hub that does not know the field. */
  echoesLiveProtocol = true
  /** What the hub's next answer says it holds: a spec may set it, for an answer to some other call. */
  heard: LiveProtocol | null = null

  heardLiveProtocol(): LiveProtocol | null {
    const said = this.heard
    this.heard = null
    return said
  }

  readonly walkieTokens: Array<{ ref: PushRegistrationRef; tokens: PushWalkieTokens }> = []

  async setWalkieTokens(ref: PushRegistrationRef, tokens: PushWalkieTokens): Promise<PushCallTokenResult> {
    this.walkieTokens.push({ ref, tokens })
    return this.failureFor('setWalkieTokens') ?? { ok: true, hubId: 'fake-hub' }
  }

  async setCallToken(ref: PushRegistrationRef, voipToken: string | null): Promise<PushCallTokenResult> {
    this.callTokens.push({ ref, voipToken })
    return (
      this.failureFor('setCallToken') ?? {
        ok: true,
        hubId: 'fake-hub',
        ...(this.relayBaseUrl === null ? {} : { relayBaseUrl: this.relayBaseUrl }),
      }
    )
  }

  async rotateKey(ref: PushRegistrationRef, publicKeyJwk: string, keyFingerprint: string): Promise<PushUnregisterResult> {
    this.keyRotations.push({ ref, publicKeyJwk, keyFingerprint })
    return this.failureFor('rotateKey') ?? { ok: true }
  }

  async confirmOwnership(ref: PushRegistrationRef): Promise<PushUnregisterResult> {
    this.confirmations.push(ref)
    const failure = this.failureFor('confirmOwnership')
    if (failure !== null) return failure
    return this.ownedDeviceIds.has(ref.deviceId) ? { ok: true } : { ok: false, reason: 'rejected' }
  }

  async unregister(ref: PushRegistrationRef): Promise<PushUnregisterResult> {
    this.unregistered.push(ref)
    return this.failureFor('unregister') ?? { ok: true }
  }
}
