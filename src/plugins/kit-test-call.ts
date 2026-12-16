/**
 * kit-test-call — `useKitSendTestCall` (host API 17): ring THIS phone as a doorbell call, for the Notifications app's
 * test panel. It sits on `send-test-call.ts`, the twin of the test-push path: the phone's device and installation ids
 * are filled in by the host and never reach the app, and a failure is an answer, never a throw.
 */
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { liveSelfTestCallDeps, refusalKey, sendSelfTestCall, type TestCallDraft } from '../notifications/send-test-call.js'

export type KitTestCallEndKind = 'withdrawn' | 'answered-elsewhere'

export interface KitTestCallInput {
  /** The saved server to ring from (host API 18; `useKitTestTargets` lists them). Absent: the active server. Not saved, or no registration there: `failed`, never the active one. */
  readonly serverId?: string
  /** The camera that rings. Absent: the first doorbell the person can see, else the first camera. */
  readonly cameraId?: number
  /** Seconds before the ring leaves. Absent: now. */
  readonly delaySeconds?: 0 | 5 | 10 | 30
  /** How long the ring lasts, 5 to 120. Absent: the doorbell's own ring time. */
  readonly ringSeconds?: number
  /** End the ring early, as a call answered elsewhere or withdrawn; `afterSeconds` must be shorter than the ring. Absent: it runs out unanswered. */
  readonly end?: { readonly kind: KitTestCallEndKind; readonly afterSeconds: number }
}

export type KitTestCallRefusal =
  | 'not-own-device'
  | 'installation-mismatch'
  | 'rate-limited'
  | 'no-call-token'
  | 'camera-not-visible'
  | 'no-camera'
  | 'camera-busy'
  | 'not-ringable'
  | 'not-sent'

export type KitTestCallResult =
  | { readonly status: 'sent'; readonly callId: string; readonly cameraId: number; readonly ringSeconds: number; readonly end?: KitTestCallInput['end'] }
  | { readonly status: 'scheduled'; readonly callId: string; readonly cameraId: number; readonly ringSeconds: number; readonly startsAtMs: number; readonly end?: KitTestCallInput['end'] }
  | { readonly status: 'refused'; readonly reason: KitTestCallRefusal; readonly retryAfter?: number; readonly detail?: string; readonly error: string }
  | { readonly status: 'failed'; readonly error: string }

export interface KitSendTestCall {
  readonly send: (input: KitTestCallInput) => Promise<KitTestCallResult>
}

export function useKitSendTestCall(): KitSendTestCall {
  const { t } = useTranslation()
  const send = useCallback(
    async (input: KitTestCallInput): Promise<KitTestCallResult> => {
      const { serverId, ...draft }: KitTestCallInput = input
      const outcome = await sendSelfTestCall(draft satisfies TestCallDraft, liveSelfTestCallDeps(serverId))
      if (outcome.kind === 'error') return { status: 'failed', error: t(outcome.key) }
      const result = outcome.result
      if (result.status === 'refused') {
        return {
          status: 'refused',
          reason: result.reason,
          ...(result.retryAfter === undefined ? {} : { retryAfter: result.retryAfter }),
          ...(result.detail === undefined ? {} : { detail: result.detail }),
          error: t(refusalKey(result.reason)),
        }
      }
      return result
    },
    [t],
  )
  return { send }
}
