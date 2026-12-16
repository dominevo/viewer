/**
 * send-test-push — the one path of "send a test notification to THIS phone": the kit hook (host API 10)
 * calls it. The phone's `deviceId` / `installationId` are filled in HERE, from the hub's record of this
 * installation; a caller supplies only the kinds and the camera.
 */
import { capMutateOrThrow } from '../data/cap-query.js'
import { isQueryDeadlineError, withQueryDeadline } from '../data/query-deadline.js'
import { log } from '../lib/logger.js'
import { listOwnDevices } from '../personal-device/registration.js'
import { registrationDeps } from '../personal-device/runtime.js'
import { domainCodeOf } from './registration/hub-push-calls.js'
import { getBoundHubClient } from './registration/runtime.js'
import { TEST_PUSH_TIMEOUT_MS, testPushInput, type TestPushDraft, type TestPushInput, type TestPushResult } from './test-push.js'

/** The hub's refusal of a `bucketId` the caller cannot see. */
const BUCKET_NOT_FOUND_CODE = 'personal-device.bucket-not-found'

export type SelfTestPushOutcome =
  | { readonly kind: 'done'; readonly result: TestPushResult }
  | { readonly kind: 'error'; readonly key: string; readonly reason?: 'bucket-not-found' }

/** What the send needs from the app: this installation's record at the hub, and the one hub call. */
export interface SelfTestPushDeps {
  readonly own: () => Promise<{ readonly deviceId: number; readonly installationId: string } | 'no-hub' | 'not-registered'>
  readonly call: (input: TestPushInput) => Promise<TestPushResult>
}

export function liveSelfTestPushDeps(): SelfTestPushDeps {
  return {
    own: async () => {
      const client = getBoundHubClient()
      const deps = registrationDeps()
      if (client === null || deps === null) return 'no-hub'
      const own = await listOwnDevices(deps)
      if (own.kind !== 'devices' || own.current === null) return 'not-registered'
      return { deviceId: own.current.deviceId, installationId: own.current.installationId }
    },
    call: (input) => {
      const client = getBoundHubClient()
      if (client === null) return Promise.reject(new Error('not connected'))
      return withQueryDeadline(capMutateOrThrow(client, 'personalDeviceApp', 'sendSelfTestPush', input), 'personalDeviceApp.sendSelfTestPush', TEST_PUSH_TIMEOUT_MS)
    },
  }
}

export async function sendSelfTestPush(draft: TestPushDraft, deps: SelfTestPushDeps = liveSelfTestPushDeps()): Promise<SelfTestPushOutcome> {
  try {
    const own = await deps.own()
    if (own === 'no-hub') return { kind: 'error', key: 'v2.testPush.notConnected' }
    if (own === 'not-registered') return { kind: 'error', key: 'v2.testPush.notRegistered' }
    return { kind: 'done', result: await deps.call(testPushInput(own.deviceId, own.installationId, draft)) }
  } catch (error: unknown) {
    log.warn('settings', 'test push failed', { error: error instanceof Error ? error.message : String(error) }) // i18n-ok: log detail
    if (domainCodeOf(error) === BUCKET_NOT_FOUND_CODE) return { kind: 'error', key: 'v2.testPush.bucketNotFound', reason: 'bucket-not-found' }
    return { kind: 'error', key: isQueryDeadlineError(error) ? 'v2.testPush.timeout' : 'v2.testPush.status.failed' }
  }
}
