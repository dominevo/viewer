/**
 * The system's side of an answered doorbell call (planning#972, planning#909), from the first render of its place until
 * it goes: the one owner of the call's end, its audio claim, Android's talk service and what the hub is told.
 * The screen, which another app draws and which loads on first use, only asks for the call to be closed.
 *
 * The hub is told ONE thing per call. `answer` stops every other phone and ends the ring on the hub, with no way back,
 * so it is sent when the screen is there and the visitor has somebody; with native sound, when native says the call is
 * live, screen or none. A call that is over before that is a `decline`: this phone is out, and the others keep ringing.
 */
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'

import { useAudioClaim } from '../audio/use-audio-claim.js'
import { log } from '../lib/logger.js'
import { useNotice } from '../components/ui/confirm.js'
import { answeredCallServer, callSoundOf, isAnsweredCall } from './answered-ring.js'
import { HUB_TOO_OLD, type NativeCallStatus } from './call-sound.js'
import { endCall } from './end-call.js'
import { ringReplyPorts } from './ring-reply-ports.js'
import { replyToRing, type RingReply } from './ring-reply.js'
import { useNativeCall, type NativeCall } from './use-native-call.js'

export interface SystemCallInput {
  readonly deviceId: number
  /** The hub's event id of the press; absent when the page was opened by hand. */
  readonly callId?: string | undefined
}

export interface SystemCall {
  /** The call has ended, whoever ended it. */
  readonly over: boolean
  /** Who carries its sound, fixed at the answer; `native` comes with what native says of it. */
  readonly hearing: CallHearing
  /** Its screen is drawn: with the screen's own sound the hub is told that this phone answered. */
  readonly served: () => void
  /** Ends the call and stays on the page. */
  readonly end: (cause: string) => void
  /** Ends the call and leaves the page. */
  readonly close: (cause: string) => void
}

export type CallHearing =
  | { readonly sound: 'webrtc' }
  | { readonly sound: 'page' }
  | { readonly sound: 'needs-update' }
  | ({ readonly sound: 'native' } & NativeCall)

export function leaveCallPage(): void {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** One call per mount: the place draws a new one for another `callId`. */
export function useSystemCall({ deviceId, callId }: SystemCallInput): SystemCall {
  const [over, setOver] = useState(false)
  const ended = useRef(false)
  const replied = useRef(false)
  const left = useRef(false)
  const toldHubTooOld = useRef(false)
  const notice = useNotice()
  const { t } = useTranslation()
  const [sound] = useState(() => callSoundOf(callId))
  // An answered call holds the app's audio claim from the answer until it ends, whoever carries its sound: speech stops
  // and a restart to update waits. The claim is a note in the app, it does not touch the phone's audio session.
  useAudioClaim('call', sound !== 'needs-update' && isAnsweredCall(callId) && !over)
  // The screen or its page listens and talks.
  const isOnScreen = sound === 'webrtc' || sound === 'page'

  const reply = useCallback((what: RingReply): void => {
    if (callId === undefined || replied.current || !isAnsweredCall(callId)) return
    replied.current = true
    log.info('ring', 'telling the hub what this phone did', { tags: { deviceId }, reply: what })
    void replyToRing(what, { callId, serverId: answeredCallServer(callId) }, ringReplyPorts())
  }, [callId, deviceId])

  /** False when it had already ended. */
  const finish = useCallback((cause: string, endSystemCall: boolean): boolean => {
    if (ended.current) return false
    ended.current = true
    setOver(true)
    log.info('ring', 'call closing', { tags: { deviceId }, cause })
    // Nothing is sent for a call whose answer the hub already has.
    reply('decline')
    void endCall({ deviceId, callId, endSystemCall })
    return true
  }, [callId, deviceId, reply])

  const served = useCallback(() => { if (isOnScreen) reply('answer') }, [isOnScreen, reply])
  const end = useCallback((cause: string): void => { finish(cause, true) }, [finish])
  const leave = useCallback((): void => {
    if (left.current) return
    left.current = true
    leaveCallPage()
  }, [])
  // A page that stayed to say why the call is over is left by the same press.
  const close = useCallback((cause: string): void => { finish(cause, true); leave() }, [finish, leave])

  const onStatus = useCallback((status: NativeCallStatus, heard: boolean): void => {
    if (status.state === 'live') reply('answer')
    if (status.state !== 'ended') return
    // Ended before anybody listened: no end event follows, and the page stays to say why.
    if (!heard) finish(status.end ?? 'ended', false)
    else if (status.end === HUB_TOO_OLD && !toldHubTooOld.current) {
      toldHubTooOld.current = true
      notice({ title: t('v2.call.notOpenedTitle'), message: t('v2.call.endedHubOld') })
    }
  }, [finish, notice, reply, t])
  const native = useNativeCall({
    callId: sound === 'native' && callId !== undefined ? callId : null,
    deviceId,
    onStatus,
  })
  const hearing: CallHearing = sound === 'native' ? { sound, ...native } : { sound }

  // An end that did not start here: the system call UI, the lock screen, a headset, or the hub's cancel.
  useEffect(() => {
    let gone = false
    let unsubscribe = (): void => undefined
    void (async () => {
      try {
        const kit = await import('dominevo-push-kit')
        if (gone || !kit.isRingAvailable || callId === undefined) return
        unsubscribe = kit.onRingEvent('onRingEnded', (body) => {
          if (body['callId'] !== callId) return
          if (finish(typeof body['cause'] === 'string' ? body['cause'] : 'ended', false)) leave()
        })
        // Not after the end: nothing would stop it.
        if (Platform.OS === 'android' && isOnScreen && !ended.current) await kit.startRingTalkService(callId, deviceId, null)
      } catch (e) {
        log.warn('ring', 'the call could not reach the ring module', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) })
      }
    })()
    return () => {
      gone = true
      unsubscribe()
    }
  }, [callId, deviceId, finish, isOnScreen, leave])

  // Leaving the page any other way (back, sign-out, another server) ends the call too.
  useEffect(() => () => { finish('unmount', true) }, [finish])

  return { over, hearing, served, end, close }
}
