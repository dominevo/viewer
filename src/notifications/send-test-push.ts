/**
 * send-test-push — the one path of "send a test notification to THIS phone": the kit hook (host API 10)
 * calls it. The phone's `deviceId` / `installationId` are filled in HERE, from the hub's record of this
 * installation; a caller supplies only the kinds and the camera.
 *
 * Host API 18: a `serverId` names another saved hub (see `saved-hub-wire.ts`); absent, or the active server's id,
 * is the live client as before. A target that is not saved, or holds no registration of this phone, is an error
 * outcome — never the active hub.
 */
import { z } from 'zod'
import { capMutateOrThrow } from '../data/cap-query.js'
import { isQueryDeadlineError, withQueryDeadline } from '../data/query-deadline.js'
import { renewSessionInBackground } from '../app/shared-renewer.js'
import { commandErrorKey } from '../lib/command-error-text.js'
import { log } from '../lib/logger.js'
import { listOwnDevices } from '../personal-device/registration.js'
import { registrationDeps } from '../personal-device/runtime.js'
import { domainCodeOf } from './registration/hub-push-calls.js'
import { getBoundHubClient, getBoundHubServerId, personalDeviceIdAtHub, personalInstallationId, savedHubStore } from './registration/runtime.js'
import { openSavedHub, type SavedHubCaller } from './saved-hub-wire.js'
import { TEST_PUSH_TIMEOUT_MS, testPushInput, type TestPushDraft, type TestPushInput, type TestPushResult } from './test-push.js'

/** The hub's refusal of a `groupId` that does not exist or that the caller may not test. */
const GROUP_NOT_FOUND_CODE = 'personal-device.group-not-found'

/** What a send reports of the hub's answer: the status is all the kit hands on. */
export type SelfTestPushAnswer = Pick<TestPushResult, 'status'>

export type SelfTestPushOutcome =
  | { readonly kind: 'done'; readonly result: SelfTestPushAnswer }
  | { readonly kind: 'error'; readonly key: string; readonly reason?: 'group-not-found' }

/** Where `own` found nothing to send from. */
export type OwnRecordMiss = 'no-hub' | 'not-registered' | 'unknown-server'

/** What the send needs from the app: this installation's record at the hub, and the one hub call. */
export interface SelfTestPushDeps {
  readonly own: () => Promise<{ readonly deviceId: number; readonly installationId: string } | OwnRecordMiss>
  readonly call: (input: TestPushInput) => Promise<SelfTestPushAnswer>
}

const SelfTestPushAnswerSchema = z.object({ status: z.enum(['sent', 'no-registration', 'push-lost', 'relay-disabled', 'rate-limited', 'refused', 'not-sendable', 'failed']) })

/** The own-record lookup and the caller for a saved hub that is not the active one. */
export interface SavedHubTarget {
  readonly own: SelfTestPushDeps['own']
  readonly caller: () => Promise<SavedHubCaller>
}

/** `null`: the target is the live client's hub (no `serverId`, or the active server's own id). */
export function savedHubTarget(serverId: string | undefined): SavedHubTarget | null {
  if (serverId === undefined || serverId === getBoundHubServerId()) return null
  let opened: ReturnType<typeof openSavedHub> | null = null
  const open = (): ReturnType<typeof openSavedHub> => (opened ??= openSavedHub(savedHubStore(), serverId, undefined, renewSessionInBackground))
  return {
    own: async () => {
      const lookup = await open()
      if (lookup.kind === 'unknown-server') return 'unknown-server'
      if (lookup.kind === 'no-session') return 'no-hub'
      const deviceId = await personalDeviceIdAtHub(serverId)
      if (deviceId === null) return 'not-registered'
      return { deviceId, installationId: await personalInstallationId() }
    },
    caller: async () => {
      const lookup = await open()
      if (lookup.kind !== 'found') throw new Error('hub not reachable')
      return lookup.caller
    },
  }
}

export function liveSelfTestPushDeps(serverId?: string): SelfTestPushDeps {
  const saved = savedHubTarget(serverId)
  if (saved !== null) {
    return {
      own: saved.own,
      call: async (input) => {
        const caller = await saved.caller()
        const answer = await withQueryDeadline(caller.mutate('personalDeviceApp.sendSelfTestPush', input, TEST_PUSH_TIMEOUT_MS), 'personalDeviceApp.sendSelfTestPush', TEST_PUSH_TIMEOUT_MS)
        return SelfTestPushAnswerSchema.parse(answer)
      },
    }
  }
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

/** The i18n key of an own-record miss: one place, shared by the push and the call. */
export function ownMissKey(miss: OwnRecordMiss): string {
  if (miss === 'no-hub') return 'v2.testPush.notConnected'
  if (miss === 'unknown-server') return 'v2.testPush.unknownServer'
  return 'v2.testPush.notRegistered'
}

export async function sendSelfTestPush(draft: TestPushDraft, deps: SelfTestPushDeps = liveSelfTestPushDeps()): Promise<SelfTestPushOutcome> {
  try {
    const own = await deps.own()
    if (typeof own === 'string') return { kind: 'error', key: ownMissKey(own) }
    return { kind: 'done', result: await deps.call(testPushInput(own.deviceId, own.installationId, draft)) }
  } catch (error: unknown) {
    log.warn('settings', 'test push failed', { error: error instanceof Error ? error.message : String(error) }) // i18n-ok: log detail
    if (domainCodeOf(error) === GROUP_NOT_FOUND_CODE) return { kind: 'error', key: 'v2.testPush.groupNotFound', reason: 'group-not-found' }
    return { kind: 'error', key: isQueryDeadlineError(error) ? 'v2.testPush.timeout' : (commandErrorKey(error) ?? 'v2.testPush.status.failed') }
  }
}
