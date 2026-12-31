/**
 * The hub calls of a phone registered for calls only (planning#1756). The registration carries the phone's send
 * credential: it goes straight to the client, is never logged and never enters a query cache.
 */
import { capMutateOrThrow } from '../../data/cap-query.js'
import {
  codeOf,
  domainCodeOf,
  hubFailureReason,
  parseExtensionCredential,
  parseMediaBase,
  type HubRegisterPushAnswer,
  type HubRegisterPushInput,
} from './hub-push-calls.js'
import type { PushRegistrationFailureReason } from './provider.js'

export type AndroidRegisterAnswer =
  | ({ readonly ok: true } & HubRegisterPushAnswer)
  /** `isTooOld`: the hub does not know the platform, so it refused the input. */
  | { readonly ok: false; readonly reason: PushRegistrationFailureReason; readonly isTooOld: boolean }

export type CallPushUpdateAnswer = 'ok' | 'refused' | 'unreachable'

export interface AndroidCallHub {
  register(input: HubRegisterPushInput): Promise<AndroidRegisterAnswer>
  /** `updatePush` with `callPush: true`: the relay holds a new token. */
  sayCallPush(deviceId: number, installationId: string): Promise<CallPushUpdateAnswer>
}

export function createAndroidCallHub(client: () => Record<string, unknown> | null): AndroidCallHub {
  return {
    async register(input) {
      const hub = client()
      if (hub === null) return { ok: false, reason: 'unreachable', isTooOld: false }
      try {
        const answer = await capMutateOrThrow(hub, 'personalDeviceApp', 'registerPush', input)
        if (answer.ok !== true) return { ok: false, reason: 'rejected', isTooOld: false }
        return {
          ok: true,
          extensionCredential: parseExtensionCredential(Reflect.get(answer, 'extensionCredential')),
          mediaBase: parseMediaBase(Reflect.get(answer, 'mediaBase')),
        }
      } catch (error: unknown) {
        const isTooOld = codeOf(error) === 'BAD_REQUEST' && domainCodeOf(error) === null
        return { ok: false, reason: isTooOld ? 'unsupported' : hubFailureReason(error), isTooOld }
      }
    },
    async sayCallPush(deviceId, installationId) {
      const hub = client()
      if (hub === null) return 'unreachable'
      try {
        const answer = await capMutateOrThrow(hub, 'personalDeviceApp', 'updatePush', { deviceId, installationId, callPush: true })
        return answer.ok === true ? 'ok' : 'refused'
      } catch (error: unknown) {
        // A refusal of the provider (the other platform's record, a device that is gone) is mended by registering.
        return domainCodeOf(error) !== null || hubFailureReason(error) === 'rejected' ? 'refused' : 'unreachable'
      }
    },
  }
}
