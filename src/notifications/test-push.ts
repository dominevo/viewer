/**
 * The test notification's model (planning#1129): which media kinds the operator asked for, the input of
 * `personalDeviceApp.sendSelfTestPush`, and what the hub answered per kind. Pure, so the mapping is pinned in a spec.
 */
import type { CapInput, CapOutput } from '../data/cap-types.js'

export const TEST_PUSH_KINDS = ['image', 'gif', 'video', 'live'] as const
export type TestPushKind = (typeof TEST_PUSH_KINDS)[number]

/** The UI waits this long for the hub: a gif or a video is rendered before the send (the hub says 5 to 15 s). */
export const TEST_PUSH_TIMEOUT_MS = 30_000

/** `groupId` is named here until the pinned `@dominevo/types` carries it (planning#1259): it replaced the notification bucket. */
export type TestPushInput = Omit<CapInput<'personalDeviceApp', 'sendSelfTestPush'>, 'bucketId'> & { readonly groupId?: string }
export type TestPushResult = CapOutput<'personalDeviceApp', 'sendSelfTestPush'>
export type TestPushMedia = NonNullable<TestPushResult['media']>[number]

export interface TestPushDraft {
  readonly kinds: readonly TestPushKind[]
  readonly cameraDeviceId: number | null
  /** The notification group to simulate (host API 20): the phone shows the group's identity. Absent: the plain test. */
  readonly groupId?: string
}

/** The picked kinds, in the fixed order of {@link TEST_PUSH_KINDS}. */
export function sendableKinds(kinds: readonly TestPushKind[]): readonly TestPushKind[] {
  return TEST_PUSH_KINDS.filter((kind) => kinds.includes(kind))
}

/** No kind picked: the input carries neither field, so the push is the plain one it always was. */
export function testPushInput(deviceId: number, installationId: string, draft: TestPushDraft): TestPushInput {
  const mediaKinds = [...sendableKinds(draft.kinds)]
  const base = draft.groupId === undefined ? { deviceId, installationId } : { deviceId, installationId, groupId: draft.groupId }
  if (mediaKinds.length === 0) return base
  return draft.cameraDeviceId === null ? { ...base, mediaKinds } : { ...base, mediaKinds, cameraDeviceId: draft.cameraDeviceId }
}

/** A kind needs a camera to render from. */
export function testPushReady(draft: TestPushDraft): boolean {
  return sendableKinds(draft.kinds).length === 0 || draft.cameraDeviceId !== null
}

const STATUS_KEYS: ReadonlyMap<string, string> = new Map([
  ['sent', 'v2.testPush.status.sent'],
  ['no-registration', 'v2.testPush.status.noRegistration'],
  ['push-lost', 'v2.testPush.status.pushLost'],
  ['relay-disabled', 'v2.testPush.status.relayDisabled'],
  ['rate-limited', 'v2.testPush.status.rateLimited'],
  ['refused', 'v2.testPush.status.refused'],
  ['not-sendable', 'v2.testPush.status.notSendable'],
  ['failed', 'v2.testPush.status.failed'],
])

export function statusKey(status: string): string {
  return STATUS_KEYS.get(status) ?? 'v2.testPush.status.failed'
}
