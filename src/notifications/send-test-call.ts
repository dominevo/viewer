/**
 * send-test-call — the one path of "ring THIS phone as a doorbell call" (host API 17): the kit hook calls it.
 * Like `send-test-push.ts`, the phone's `deviceId` / `installationId` are filled in HERE from the hub's record of
 * this installation; a caller supplies only the camera, the delay, the ring time and when the ring ends.
 */
import type { CapInput, CapOutput } from '../data/cap-types.js'
import { capMutateOrThrow } from '../data/cap-query.js'
import { isQueryDeadlineError, withQueryDeadline } from '../data/query-deadline.js'
import { log } from '../lib/logger.js'
import { liveSelfTestPushDeps, type SelfTestPushDeps } from './send-test-push.js'
import { getBoundHubClient } from './registration/runtime.js'
import { TEST_PUSH_TIMEOUT_MS } from './test-push.js'

export type TestCallInput = CapInput<'personalDeviceApp', 'sendSelfTestCall'>
export type TestCallResult = CapOutput<'personalDeviceApp', 'sendSelfTestCall'>

/** What the caller of a test call chooses; the phone's own ids are not part of it. */
export type TestCallDraft = Omit<TestCallInput, 'deviceId' | 'installationId'>

export type SelfTestCallOutcome =
  | { readonly kind: 'done'; readonly result: TestCallResult }
  | { readonly kind: 'error'; readonly key: string }

export interface SelfTestCallDeps {
  readonly own: SelfTestPushDeps['own']
  readonly call: (input: TestCallInput) => Promise<TestCallResult>
}

export function liveSelfTestCallDeps(): SelfTestCallDeps {
  return {
    own: liveSelfTestPushDeps().own,
    call: (input) => {
      const client = getBoundHubClient()
      if (client === null) return Promise.reject(new Error('not connected'))
      return withQueryDeadline(capMutateOrThrow(client, 'personalDeviceApp', 'sendSelfTestCall', input), 'personalDeviceApp.sendSelfTestCall', TEST_PUSH_TIMEOUT_MS)
    },
  }
}

const REFUSAL_KEYS: ReadonlyMap<string, string> = new Map([
  ['not-own-device', 'v2.testCall.refused.notOwnDevice'],
  ['installation-mismatch', 'v2.testCall.refused.installationMismatch'],
  ['rate-limited', 'v2.testCall.refused.rateLimited'],
  ['no-call-token', 'v2.testCall.refused.noCallToken'],
  ['camera-not-visible', 'v2.testCall.refused.cameraNotVisible'],
  ['no-camera', 'v2.testCall.refused.noCamera'],
  ['camera-busy', 'v2.testCall.refused.cameraBusy'],
  ['not-ringable', 'v2.testCall.refused.notRingable'],
  ['not-sent', 'v2.testCall.refused.notSent'],
])

export function refusalKey(reason: string): string {
  return REFUSAL_KEYS.get(reason) ?? 'v2.testCall.refused.notSent'
}

export async function sendSelfTestCall(draft: TestCallDraft, deps: SelfTestCallDeps = liveSelfTestCallDeps()): Promise<SelfTestCallOutcome> {
  try {
    const own = await deps.own()
    if (own === 'no-hub') return { kind: 'error', key: 'v2.testPush.notConnected' }
    if (own === 'not-registered') return { kind: 'error', key: 'v2.testPush.notRegistered' }
    return { kind: 'done', result: await deps.call({ ...draft, deviceId: own.deviceId, installationId: own.installationId }) }
  } catch (error: unknown) {
    log.warn('settings', 'test call failed', { error: error instanceof Error ? error.message : String(error) }) // i18n-ok: log detail
    return { kind: 'error', key: isQueryDeadlineError(error) ? 'v2.testPush.timeout' : 'v2.testPush.status.failed' }
  }
}
