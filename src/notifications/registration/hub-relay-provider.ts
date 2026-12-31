/**
 * The real registration provider (planning#957 5.2): register at the push relay with App Attest, then at the hub,
 * then forget the relay credential.
 *
 * The credential the relay shows once travels phone -> hub in one call and is never stored, logged or returned:
 * it lives in a local of `register` only. When the hub step fails, the relay device just created is revoked with
 * that same credential, so a failed registration leaves nothing sending to this phone.
 */
import type { HubDeviceDescription, HubPushApi, HubRegisterPushAnswer } from './hub-push-calls.js'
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
import type { LiveProtocol } from '../../store/device-settings-store.js'
import { RELAY_ONLY_PREFIX } from './provider.js'
import { createRelayClient, type RelayAttestPort, type RelayClient, type RelayFetch } from './relay-client.js'

export interface PersonalDeviceIdentity {
  /** Random, made at install and kept; a reinstall makes a new one. */
  installationId(): Promise<string>
  /** What the hub shows for the device besides its name. */
  describe(): HubDeviceDescription
}

export interface HubRelayProviderDeps {
  readonly hub: HubPushApi
  readonly attest: RelayAttestPort
  readonly fetch: RelayFetch
  readonly identity: PersonalDeviceIdentity
  readonly onError: (message: string, error: unknown) => void
  /** Which step of a register pass failed, and whether the undo ran. No token, key or credential. */
  readonly onInfo?: (message: string, detail: unknown) => void
}

function parseDeviceId(ref: PushRegistrationRef): number | null {
  const id = Number(ref.deviceId)
  return Number.isInteger(id) && id > 0 ? id : null
}

export function createHubRelayProvider(deps: HubRelayProviderDeps): PushRegistrationProvider {
  async function relayFor(): Promise<
    { ok: true; relay: RelayClient; hubId: string; kept: { relayBaseUrl?: string } } | PushRegistrationFailure
  > {
    const info = await deps.hub.getPushRelayInfo()
    if (!info.ok) {
      deps.onInfo?.('register step failed: getPushRelayInfo', info.reason)
      return info
    }
    return {
      ok: true,
      hubId: info.value.hubId,
      kept: info.value.relayBaseUrl.startsWith('https://') ? { relayBaseUrl: info.value.relayBaseUrl } : {},
      relay: createRelayClient({ fetch: deps.fetch, baseUrl: info.value.relayBaseUrl, attest: deps.attest }),
    }
  }

  /** The credential and the https base it is written with are both the hub's answer (`mediaBase`); the app derives nothing. */
  function credentialOf(answer: HubRegisterPushAnswer): { extensionCredential?: ExtensionCredential } {
    const { extensionCredential: minted, mediaBase: apiBaseUrl } = answer
    if (minted === null) return {}
    if (apiBaseUrl === null) {
      deps.onInfo?.('extension credential not kept', 'no https hub base for the extensions')
      return {}
    }
    deps.onInfo?.('extension credential minted', `expires ${new Date(minted.expiresAt).toISOString()}`)
    return { extensionCredential: { apiBaseUrl, token: minted.token, expiresAt: minted.expiresAt } }
  }

  return {
    async register(request: PushRegistrationRequest): Promise<PushRegisterResult> {
      const relay = await relayFor()
      if (!relay.ok) return relay
      // The relay first: a relay that is not switched on (404) must leave no trace on the hub.
      const registered = await relay.relay.register({
        appId: request.appId,
        apnsToken: request.apnsToken,
        hubId: relay.hubId,
        appVersion: deps.identity.describe().appVersion,
      })
      if (!registered.ok) {
        deps.onInfo?.('register step failed: relay.register', registered.reason)
        return registered
      }
      const { relayDeviceId, sendCredential, appAttestKeyId } = registered.value

      // The hub does not hold the credential until it accepts it: on any hub failure the relay device just made is
      // revoked with the credential only we have; if that fails too it is queued by assertion (no secret kept).
      const undo = async (failure: PushRegistrationFailure): Promise<PushRegistrationFailure> => {
        const revoked = await relay.relay.revoke({ relayDeviceId, credential: sendCredential })
        deps.onInfo?.('register undo ran', revoked.ok ? 'relay device revoked' : `revoke failed: ${revoked.reason}`)
        if (revoked.ok) return failure
        deps.onError('relay device could not be revoked after the hub refused it', revoked.reason)
        return {
          ok: false,
          reason: failure.reason,
          revokeLater: { deviceId: `${RELAY_ONLY_PREFIX}${relayDeviceId}`, relayDeviceId, appAttestKeyId },
        }
      }

      const installationId = await deps.identity.installationId()
      const device = await deps.hub.ensureDevice({
        installationId,
        ...deps.identity.describe(),
        name: request.deviceName,
      })
      if (!device.ok) {
        deps.onInfo?.('register step failed: ensureDevice', device.reason)
        return undo(device)
      }
      const stored = await deps.hub.registerPush({
        deviceId: device.value,
        installationId,
        platform: 'ios',
        appId: request.appId,
        environment: 'production',
        apnsToken: request.apnsToken,
        publicKeyJwk: request.publicKeyJwk,
        keyFingerprint: request.keyFingerprint,
        relay: { relayDeviceId, sendCredential },
        ...(request.extensionCredential === undefined ? {} : { extensionCredential: request.extensionCredential }),
      })
      if (!stored.ok) {
        deps.onInfo?.('register step failed: registerPush', stored.reason)
        return undo(stored)
      }
      return {
        ok: true,
        registration: {
          deviceId: String(device.value),
          keyFingerprint: request.keyFingerprint,
          relayDeviceId,
          appAttestKeyId,
          ...relay.kept,
          ...credentialOf(stored.value),
        },
      }
    },

    async updateToken(ref: PushRegistrationRef, apnsToken: string): Promise<PushUnregisterResult> {
      const deviceId = parseDeviceId(ref)
      // No relay ids: nothing to update, and the phone must register again.
      if (deviceId === null || ref.relayDeviceId === undefined || ref.appAttestKeyId === undefined) {
        return { ok: false, reason: 'rejected' }
      }
      const relay = await relayFor()
      if (!relay.ok) return relay
      const moved = await relay.relay.updateToken({
        relayDeviceId: ref.relayDeviceId,
        appAttestKeyId: ref.appAttestKeyId,
        apnsToken,
      })
      if (!moved.ok) return moved
      const updated = await deps.hub.updatePush({
        deviceId,
        installationId: await deps.identity.installationId(),
        apnsToken,
      })
      return updated.ok ? { ok: true } : updated
    },

    async setCallToken(ref: PushRegistrationRef, voipToken: string | null): Promise<PushCallTokenResult> {
      const deviceId = parseDeviceId(ref)
      if (deviceId === null || ref.relayDeviceId === undefined || ref.appAttestKeyId === undefined) {
        return { ok: false, reason: 'rejected' }
      }
      const relay = await relayFor()
      if (!relay.ok) return relay
      // The relay sends, the hub decides who may be rung: both must hold the token, the relay first (a hub that
      // believes in a token the relay lacks would ring nobody, and say so only in its log).
      const held = await relay.relay.setVoipToken({
        relayDeviceId: ref.relayDeviceId,
        appAttestKeyId: ref.appAttestKeyId,
        voipToken,
      })
      if (!held.ok) return held
      const updated = await deps.hub.updatePush({
        deviceId,
        installationId: await deps.identity.installationId(),
        voipToken,
      })
      return updated.ok ? { ok: true, hubId: relay.hubId, ...relay.kept } : updated
    },

    async setWidgetToken(ref: PushRegistrationRef, widgetToken: string | null): Promise<PushUnregisterResult> {
      if (parseDeviceId(ref) === null || ref.relayDeviceId === undefined || ref.appAttestKeyId === undefined) {
        return { ok: false, reason: 'rejected' }
      }
      const relay = await relayFor()
      if (!relay.ok) return relay
      return relay.relay.setWidgetToken({ relayDeviceId: ref.relayDeviceId, appAttestKeyId: ref.appAttestKeyId, widgetToken })
    },

    async setWidgetPush(ref: PushRegistrationRef, enabled: boolean): Promise<PushUnregisterResult> {
      const deviceId = parseDeviceId(ref)
      if (deviceId === null) return { ok: false, reason: 'rejected' }
      const updated = await deps.hub.setWidgetPush({
        deviceId,
        installationId: await deps.identity.installationId(),
        widgetPush: enabled,
      })
      return updated.ok ? { ok: true } : updated
    },

    async setLiveProtocol(ref: PushRegistrationRef, liveProtocol: LiveProtocol): Promise<PushUnregisterResult> {
      const deviceId = parseDeviceId(ref)
      if (deviceId === null) return { ok: false, reason: 'rejected' }
      const installationId = await deps.identity.installationId()
      const updated = await deps.hub.setLiveProtocol({ deviceId, installationId, liveProtocol })
      return updated.ok ? { ok: true } : updated
    },

    heardLiveProtocol(): LiveProtocol | null {
      return deps.hub.heardLiveProtocol()
    },

    async setWalkieTokens(ref: PushRegistrationRef, tokens: PushWalkieTokens): Promise<PushCallTokenResult> {
      const deviceId = parseDeviceId(ref)
      if (deviceId === null || ref.relayDeviceId === undefined || ref.appAttestKeyId === undefined) {
        return { ok: false, reason: 'rejected' }
      }
      const relay = await relayFor()
      if (!relay.ok) return relay
      // Relay first, as the call token: a hub that believes in a token the relay lacks would wake nobody.
      const held = await relay.relay.setWalkieTokens({
        relayDeviceId: ref.relayDeviceId,
        appAttestKeyId: ref.appAttestKeyId,
        watchVoipToken: tokens.watch?.voipToken ?? null,
      })
      if (!held.ok) return held
      const updated = await deps.hub.updatePush({
        deviceId,
        installationId: await deps.identity.installationId(),
        watch: tokens.watch,
      })
      return updated.ok ? { ok: true, hubId: relay.hubId } : updated
    },

    async rotateKey(ref, publicKeyJwk, keyFingerprint): Promise<PushUnregisterResult> {
      const deviceId = parseDeviceId(ref)
      if (deviceId === null) return { ok: false, reason: 'rejected' }
      const updated = await deps.hub.updatePush({
        deviceId,
        installationId: await deps.identity.installationId(),
        publicKeyJwk,
        keyFingerprint,
      })
      return updated.ok ? { ok: true } : updated
    },

    async confirmOwnership(ref, apnsToken): Promise<PushUnregisterResult> {
      const deviceId = parseDeviceId(ref)
      // An id this hub could never have issued is not its own.
      if (deviceId === null) return { ok: false, reason: 'rejected' }
      const confirmed = await deps.hub.confirmDevice({ deviceId, installationId: await deps.identity.installationId(), apnsToken })
      return confirmed.ok ? { ok: true } : confirmed
    },

    async unregister(ref): Promise<PushUnregisterResult> {
      if (ref.deviceId.startsWith(RELAY_ONLY_PREFIX)) {
        if (ref.relayDeviceId === undefined || ref.appAttestKeyId === undefined) return { ok: true }
        const relay = await relayFor()
        if (!relay.ok) return relay
        const revoked = await relay.relay.revokeByAssertion({
          relayDeviceId: ref.relayDeviceId,
          appAttestKeyId: ref.appAttestKeyId,
        })
        return revoked.ok ? { ok: true } : revoked
      }
      const deviceId = parseDeviceId(ref)
      // An id the hub never issued cannot be revoked: nothing to retry.
      if (deviceId === null) return { ok: true }
      const result = await deps.hub.unregisterPush(deviceId)
      return result.ok ? { ok: true } : result
    },
  }
}
