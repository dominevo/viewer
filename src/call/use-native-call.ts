/**
 * What native says of one call with native sound: its state, read at mount and then heard, and a talk it refused
 * (planning#1756). Events of another call are not this one's. Its pass is not the screen's: `ring-pass.ts`.
 */
import { useEffect, useRef, useState } from 'react'

import { log } from '../lib/logger.js'
import { HUB_TOO_OLD, parseCallStatus, type NativeCallStatus } from './call-sound.js'
import { isCallHubTooOld } from './ring-pass.js'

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
  /** `heard` is false for the state read at mount: whatever happened before was not heard. */
  readonly onStatus: (status: NativeCallStatus, heard: boolean) => void
}

export function useNativeCall({ callId, deviceId, onStatus }: NativeCallInput): NativeCall {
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
    const unsubscribes: (() => void)[] = []
    const apply = (said: NativeCallStatus, heard: boolean): void => {
      // The call failed for want of a pass the hub cannot give: the person is told what helps.
      const isForWantOfAPass = said.state === 'ended' && said.end === 'failed' && isCallHubTooOld(said.callId)
      const next = isForWantOfAPass ? { ...said, end: HUB_TOO_OLD } : said
      setStatus(next)
      told.current(next, heard)
    }
    void (async () => {
      const kit = await import('dominevo-push-kit')
      if (gone || !kit.isRingAvailable) return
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
      for (const unsubscribe of unsubscribes) unsubscribe()
    }
  }, [callId, deviceId])

  return { status, refusal, forgetRefusal: () => setRefusal(null) }
}
