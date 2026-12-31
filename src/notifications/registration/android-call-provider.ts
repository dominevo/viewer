/**
 * The Android phone's side of the registration coordinator (planning#1756): calls only, no alert push. Native registers
 * at the relay and keeps the keys; the hub takes what native returned; only then is it confirmed, and only a confirmed
 * registration rings. The send credential lives in a local of `register` alone.
 */
import type * as AndroidKit from '../../../modules/push-kit/src/android-call-push.js'
import type { AndroidCallHub } from './android-call-hub.js'
import type { CallPushUpkeep, KeySlot, NativeRegistrationSink } from './coordinator.js'
import type { HubPushApi } from './hub-push-calls.js'
import type { PersonalDeviceIdentity } from './hub-relay-provider.js'
import type { PushRegistrationFailureReason, PushRegistrationProvider, PushRegisterResult } from './provider.js'

export type AndroidCallKit = Pick<
  typeof AndroidKit,
  | 'isAndroidCallPushAvailable'
  | 'registerAndroidCallPush'
  | 'confirmAndroidCallPush'
  | 'discardAndroidCallPush'
  | 'revokeAndroidCallPush'
  | 'readAndroidCallPushStatus'
  | 'setAndroidCallCredential'
  | 'acknowledgeAndroidCallHubUpdate'
>

export type KitLoader = () => Promise<AndroidCallKit>

/** Why the last registration at a hub did not end ringing; `ok` once it did. */
export type CallPushOutcome = AndroidKit.AndroidCallPushReason | 'hub-not-supported'

export interface AndroidCallProviderDeps {
  readonly kit: KitLoader
  readonly hub: Pick<HubPushApi, 'getPushRelayInfo' | 'ensureDevice' | 'unregisterPush'>
  readonly calls: AndroidCallHub
  readonly identity: PersonalDeviceIdentity
  readonly onOutcome: (hubKey: string, outcome: CallPushOutcome) => void
}

const FAILURE_OF: Readonly<Record<Exclude<AndroidKit.AndroidCallPushReason, 'ok'>, PushRegistrationFailureReason>> = {
  'not-supported': 'unsupported',
  'not-configured': 'unsupported',
  'no-secure-hardware': 'unsupported',
  'no-google-services': 'unsupported',
  unreachable: 'unreachable',
  refused: 'rejected',
}

const NOTHING = async (): Promise<{ ok: true }> => ({ ok: true })

export function createAndroidCallProvider(deps: AndroidCallProviderDeps): PushRegistrationProvider {
  return {
    async register(request): Promise<PushRegisterResult> {
      const push = request.callPush
      if (push === undefined) return { ok: false, reason: 'unsupported' }
      const { hubKey } = push
      const fail = (outcome: CallPushOutcome, reason: PushRegistrationFailureReason): PushRegisterResult => {
        deps.onOutcome(hubKey, outcome)
        return { ok: false, reason }
      }
      const unreached = (reason: PushRegistrationFailureReason): PushRegisterResult =>
        fail(reason === 'unsupported' ? 'hub-not-supported' : reason === 'unreachable' ? 'unreachable' : 'refused', reason)
      const info = await deps.hub.getPushRelayInfo()
      if (!info.ok) return unreached(info.reason)
      const installationId = await deps.identity.installationId()
      const device = await deps.hub.ensureDevice({ installationId, ...deps.identity.describe(), name: request.deviceName })
      if (!device.ok) return unreached(device.reason)
      if (!(await push.isStillWanted())) return { ok: false, reason: 'unsupported' }

      const kit = await deps.kit()
      const appVersion = deps.identity.describe().appVersion
      const made = await kit.registerAndroidCallPush({
        hubKey,
        relayBaseUrl: info.value.relayBaseUrl,
        appId: request.appId,
        hubId: info.value.hubId,
        ...(appVersion === undefined ? {} : { appVersion }),
      })
      if (made.reason !== 'ok') return fail(made.reason, FAILURE_OF[made.reason])
      let isConfirmed = false
      try {
        if (!(await push.isStillWanted())) return { ok: false, reason: 'unsupported' }
        const stored = await deps.calls.register({
          deviceId: device.value,
          installationId,
          platform: 'android',
          appId: request.appId,
          environment: 'production',
          publicKeyJwk: made.publicKeyJwk,
          keyFingerprint: made.keyFingerprint,
          relay: { relayDeviceId: made.relayDeviceId, sendCredential: made.sendCredential },
          callPush: true,
          ...(request.extensionCredential === undefined ? {} : { extensionCredential: request.extensionCredential }),
        })
        if (!stored.ok) return fail(stored.isTooOld ? 'hub-not-supported' : stored.reason === 'unreachable' ? 'unreachable' : 'refused', stored.reason)
        const ref = { deviceId: String(device.value) }
        if (!(await push.isStillWanted())) return { ok: false, reason: 'unsupported', revokeLater: ref }
        const minted = stored.extensionCredential
        const credential =
          minted === null || stored.mediaBase === null
            ? null
            : { apiBaseUrl: stored.mediaBase, token: minted.token, expiresAt: minted.expiresAt }
        isConfirmed = await kit.confirmAndroidCallPush(hubKey, made.relayDeviceId, credential)
        if (!isConfirmed) {
          deps.onOutcome(hubKey, 'refused')
          return { ok: false, reason: 'rejected', revokeLater: ref }
        }
        deps.onOutcome(hubKey, 'ok')
        return {
          ok: true,
          registration: {
            ...ref,
            keyFingerprint: made.keyFingerprint,
            relayDeviceId: made.relayDeviceId,
            hubId: info.value.hubId,
            ...(credential === null ? {} : { extensionCredential: credential }),
          },
        }
      } finally {
        if (!isConfirmed) await kit.discardAndroidCallPush(hubKey)
      }
    },
    async unregister(ref) {
      const deviceId = Number(ref.deviceId)
      if (!Number.isInteger(deviceId) || deviceId <= 0) return { ok: true }
      const result = await deps.hub.unregisterPush(deviceId)
      return result.ok ? { ok: true } : result
    },
    // No APNs token, call token, widget, walkie or live picture on this platform.
    updateToken: NOTHING,
    setCallToken: async () => ({ ok: false, reason: 'unsupported' }),
    setWalkieTokens: async () => ({ ok: false, reason: 'unsupported' }),
    setWidgetToken: NOTHING,
    setWidgetPush: NOTHING,
    setLiveProtocol: NOTHING,
    heardLiveProtocol: () => null,
    rotateKey: async () => ({ ok: false, reason: 'unsupported' }),
    confirmOwnership: NOTHING,
  }
}

/** The kit as the coordinator's native side: the key and the relay row are made inside `register`. */
export function createAndroidCallSink(load: KitLoader): NativeRegistrationSink {
  const statusOf = async (slot: KeySlot) =>
    slot.kind === 'legacy' ? null : (await load()).readAndroidCallPushStatus(slot.hubKey)
  return {
    isAvailable: async () => (await load()).isAndroidCallPushAvailable,
    keySlots: async () => true,
    write: async (slot, { apiEndpoint, accessToken, expiresAt }) => {
      if (slot.kind === 'legacy' || accessToken === undefined || expiresAt === undefined) return
      await (await load()).setAndroidCallCredential(slot.hubKey, { apiBaseUrl: apiEndpoint, token: accessToken, expiresAt })
    },
    credentialExpiresAt: async (slot) => (await statusOf(slot))?.credentialExpiresAt ?? null,
    clear: async (scope) => {
      if (scope !== 'all' && scope.kind === 'legacy') return
      await (await load()).revokeAndroidCallPush(scope === 'all' ? 'all' : scope.hubKey)
    },
    ensureKey: async () => ({ publicKeyJwk: '', keyFingerprint: '' }),
    commitKey: async () => undefined,
    currentFingerprint: async (slot) => (await statusOf(slot))?.keyFingerprint ?? null,
  }
}

export interface CallPushUpkeepDeps {
  readonly kit: KitLoader
  readonly calls: () => AndroidCallHub
  readonly installationId: () => Promise<string>
}

export function createCallPushUpkeep(deps: CallPushUpkeepDeps): CallPushUpkeep {
  return {
    async isLost(hubKey) {
      const status = await (await deps.kit()).readAndroidCallPushStatus(hubKey)
      return status === null || !status.registered || status.needsRegistration
    },
    async tellHub(hubKey, ref) {
      const kit = await deps.kit()
      if ((await kit.readAndroidCallPushStatus(hubKey))?.hubUpdateNeeded !== true) return 'done'
      const answer = await deps.calls().sayCallPush(Number(ref.deviceId), await deps.installationId())
      if (answer === 'ok') await kit.acknowledgeAndroidCallHubUpdate(hubKey)
      return answer === 'refused' ? 'register' : 'done'
    },
  }
}
