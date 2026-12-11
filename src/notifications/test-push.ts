/**
 * The "test notification" panel's model (planning#1129): which media kinds the operator asked for, the input of
 * `personalDeviceApp.sendSelfTestPush`, and what the hub answered per kind. Pure, so the mapping is pinned in a spec.
 */
import type { CapInput, CapOutput } from '../data/cap-types.js'

export const TEST_PUSH_KINDS = ['image', 'gif', 'video', 'live'] as const
export type TestPushKind = (typeof TEST_PUSH_KINDS)[number]

/** Kinds shown but not sendable yet (the hub cannot attach a live page to a push). */
export const TEST_PUSH_PENDING_KINDS: readonly TestPushKind[] = ['live']

/** The UI waits this long for the hub: a gif or a video is rendered before the send (the hub says 5 to 15 s). */
export const TEST_PUSH_TIMEOUT_MS = 30_000

export type TestPushInput = CapInput<'personalDeviceApp', 'sendSelfTestPush'>
export type TestPushResult = CapOutput<'personalDeviceApp', 'sendSelfTestPush'>
export type TestPushMedia = NonNullable<TestPushResult['media']>[number]

export interface TestPushDraft {
  readonly kinds: readonly TestPushKind[]
  readonly cameraDeviceId: number | null
}

export const KIND_LABEL_KEYS: Readonly<Record<TestPushKind, string>> = {
  image: 'v2.testPush.kindImage',
  gif: 'v2.testPush.kindGif',
  video: 'v2.testPush.kindVideo',
  live: 'v2.testPush.kindLive',
}

/** The kinds that can really be sent, in the fixed order of {@link TEST_PUSH_KINDS}. */
export function sendableKinds(kinds: readonly TestPushKind[]): readonly TestPushKind[] {
  return TEST_PUSH_KINDS.filter((kind) => kinds.includes(kind) && !TEST_PUSH_PENDING_KINDS.includes(kind))
}

/** Flip one kind in the draft; a pending kind never enters it. */
export function toggleKind(kinds: readonly TestPushKind[], kind: TestPushKind): readonly TestPushKind[] {
  if (TEST_PUSH_PENDING_KINDS.includes(kind)) return kinds
  return sendableKinds(kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind])
}

/** No kind picked: the input carries neither field, so the push is the plain one it always was. */
export function testPushInput(deviceId: number, installationId: string, draft: TestPushDraft): TestPushInput {
  const mediaKinds = [...sendableKinds(draft.kinds)]
  if (mediaKinds.length === 0) return { deviceId, installationId }
  return draft.cameraDeviceId === null
    ? { deviceId, installationId, mediaKinds }
    : { deviceId, installationId, mediaKinds, cameraDeviceId: draft.cameraDeviceId }
}

/** A kind needs a camera to render from. */
export function testPushReady(draft: TestPushDraft): boolean {
  return sendableKinds(draft.kinds).length === 0 || draft.cameraDeviceId !== null
}

const REASON_KEYS: ReadonlyMap<string, string> = new Map([
  ['camera-not-found', 'v2.testPush.reason.cameraNotFound'],
  ['not-a-camera', 'v2.testPush.reason.notACamera'],
  ['no-access', 'v2.testPush.reason.noAccess'],
  ['no-snapshot', 'v2.testPush.reason.noSnapshot'],
  ['no-clip-ring', 'v2.testPush.reason.noClipRing'],
  ['clip-empty', 'v2.testPush.reason.clipEmpty'],
  ['render-failed', 'v2.testPush.reason.renderFailed'],
  ['no-public-url', 'v2.testPush.reason.noPublicUrl'],
  ['not-supported', 'v2.testPush.reason.notSupported'],
  ['producer-unavailable', 'v2.testPush.reason.producerUnavailable'],
  ['trimmed', 'v2.testPush.reason.trimmed'],
  ['busy', 'v2.testPush.reason.busy'],
  ['not-sent', 'v2.testPush.reason.notSent'],
])

export const REASON_FALLBACK_KEY = 'v2.testPush.reason.unknown'

/** The text of a reason; a hub newer than this app may name one it does not know. */
export function mediaReasonKey(reason: string): string {
  return REASON_KEYS.get(reason) ?? REASON_FALLBACK_KEY
}

export interface MediaLine {
  readonly kind: TestPushKind
  readonly attached: boolean
  readonly reasonKey: string | null
}

/** One line per kind the hub answered for; a hub without a `media` field answers none. */
export function mediaLines(media: TestPushResult['media']): readonly MediaLine[] {
  if (media === undefined) return []
  return media.map((m) =>
    m.status === 'attached'
      ? { kind: m.kind, attached: true, reasonKey: null }
      : { kind: m.kind, attached: false, reasonKey: mediaReasonKey(m.reason) },
  )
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
