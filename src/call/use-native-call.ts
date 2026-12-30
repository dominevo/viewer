/**
 * What native says of one call with native sound: its state, read at mount and then heard, a talk it refused, and the
 * pass the app gets for it when it says `needsPass` (planning#1756). Events of another call are not this one's.
 */
import { useEffect, useRef, useState } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { log } from '../lib/logger.js'
import { getBoundHubServerId } from '../notifications/registration/runtime.js'
import { keepCallPass, type CallPassKeeper } from './call-pass.js'
import { callPassPort, hubProofAt } from './call-pass-adapter.js'
import { HUB_TOO_OLD, parseCallStatus, type NativeCallStatus } from './call-sound.js'

export interface NativeCall {
  readonly status: NativeCallStatus | null
  /** The word native gave for the last talk it refused; cleared by the next press. */
  readonly refusal: string | null
  readonly forgetRefusal: () => void
}

export interface NativeCallInput {
  /** Null: the sound of this call is not native, and nothing here runs. */
  readonly callId: string | null
  readonly deviceId: number
  readonly serverId: string | null
  /** `heard` is false for the state read at mount: whatever happened before was not heard. */
  readonly onStatus: (status: NativeCallStatus, heard: boolean) => void
}

export function useNativeCall({ callId, deviceId, serverId, onStatus }: NativeCallInput): NativeCall {
  const { controller } = useConnection()
  const [status, setStatus] = useState<NativeCallStatus | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const told = useRef(onStatus)
  useEffect(() => {
    told.current = onStatus
  }, [onStatus])

  useEffect(() => {
    if (callId === null) return undefined
    let gone = false
    let isHeard = false
    const unsubscribes: Array<() => void> = []
    let keeper: CallPassKeeper | null = null
    let isHubTooOld = false
    const apply = (said: NativeCallStatus, heard: boolean): void => {
      // The call failed for want of a pass the hub cannot give: the person is told what helps.
      const next = isHubTooOld && said.state === 'ended' && said.end === 'failed' ? { ...said, end: HUB_TOO_OLD } : said
      setStatus(next)
      if (next.state === 'ended') keeper?.stop()
      else keeper?.need(next.needsPass)
      told.current(next, heard)
    }
    void (async () => {
      const kit = await import('dominevo-push-kit')
      if (gone || !kit.isRingAvailable) return
      keeper = keepCallPass(
        { callId, deviceId, serverId },
        {
          port: callPassPort,
          address: (id) =>
            id === null || getBoundHubServerId() === id ? (controller.getSystem()?.serverUrl ?? null) : null,
          proof: hubProofAt,
          hand: kit.handRingPass,
          now: () => Date.now(),
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          warn: (message, detail) => log.warn('ring', message, detail),
          notSupported: () => {
            isHubTooOld = true
          },
        },
      )
      unsubscribes.push(
        kit.onRingEvent('onRingCall', (body) => {
          const next = parseCallStatus(body)
          if (next === null || next.callId !== callId) return
          isHeard = true
          apply(next, true)
        }),
        kit.onRingEvent('onRingTalkRefused', (body) => {
          if (body['callId'] === callId && typeof body['reason'] === 'string') setRefusal(body['reason'])
        }),
      )
      const read = parseCallStatus(await kit.ringCallState(callId))
      // An event that came while it was read is newer.
      if (!gone && !isHeard && read !== null) apply(read, false)
    })().catch((e: unknown) =>
      log.warn('ring', 'the call could not be followed', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      gone = true
      keeper?.stop()
      for (const unsubscribe of unsubscribes) unsubscribe()
    }
  }, [callId, deviceId, serverId, controller])

  return { status, refusal, forgetRefusal: () => setRefusal(null) }
}
