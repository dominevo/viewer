/**
 * The system's side of an answered doorbell call (planning#972, planning#909), from the first render of its place until
 * it goes: the owner of the call's end, its audio claim, Android's talk service and what the hub is told. A call with
 * native sound goes on without this place: its end and its claim are then the ring follower's (planning#1756).
 * The screen, which another app draws and which loads on first use, only asks for the call to be closed.
 *
 * `answer` stops every other phone and ends the ring on the hub, so it is sent when the screen is there and the visitor
 * has somebody; with native sound, when native says the call is live, screen or none. `decline` is sent once when the
 * call is over: before an answer only this phone is out, after it the call ends on the hub (`call-over.ts`).
 */
import { router, useNavigation } from 'expo-router'
import type { NavigationProp, ParamListBase } from 'expo-router/react-navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BackHandler, Platform } from 'react-native'

import { useAppStore } from '../apps/app-store.js'
import { useAudioClaim } from '../audio/use-audio-claim.js'
import { log } from '../lib/logger.js'
import { useNotice } from '../components/ui/confirm.js'
import { callSoundOf, isAnsweredCall } from './answered-ring.js'
import { endOtherHeldCalls, holdAnsweredCall, releaseAnsweredCall, tellCallAnswered, tellCallOver } from './call-over.js'
import { HUB_TOO_OLD, type NativeCallStatus } from './call-sound.js'
import { endCall } from './end-call.js'
import { holdFailedCallPage } from './failed-call-page.js'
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
  /** Ends the call and goes on to the camera's live view. */
  readonly openCamera: () => void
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
  const left = useRef(false)
  const toldHubTooOld = useRef(false)
  /** The call failed and this page is who says it: its end does not take the page away. */
  const saysFailure = useRef(false)
  const notice = useNotice()
  const { t } = useTranslation()
  const [sound] = useState(() => callSoundOf(callId))
  // An answered call holds the app's audio claim from the answer until it ends, whoever carries its sound: speech stops
  // and a restart to update waits. The claim is a note in the app, it does not touch the phone's audio session.
  // A native call's claim outlives this page.
  useAudioClaim('call', (sound === 'webrtc' || sound === 'page') && isAnsweredCall(callId) && !over)
  // The screen or its page listens and talks.
  const isOnScreen = sound === 'webrtc' || sound === 'page'

  useEffect(() => {
    if (callId === undefined || !isAnsweredCall(callId)) return
    endOtherHeldCalls(callId)
    if (sound === 'native') holdAnsweredCall(callId, deviceId)
  }, [callId, deviceId, sound])

  /** False when it had already ended. */
  const finish = useCallback((cause: string, endSystemCall: boolean): boolean => {
    if (ended.current) return false
    ended.current = true
    setOver(true)
    log.info('ring', 'call closing', { tags: { deviceId }, cause })
    if (callId !== undefined) {
      releaseAnsweredCall(callId)
      tellCallOver(callId, deviceId)
    }
    void endCall({ deviceId, callId, endSystemCall })
    return true
  }, [callId, deviceId])

  const answered = useCallback((): void => {
    if (callId !== undefined) tellCallAnswered(callId, deviceId)
  }, [callId, deviceId])
  const served = useCallback(() => { if (isOnScreen) answered() }, [isOnScreen, answered])
  const end = useCallback((cause: string): void => { finish(cause, true) }, [finish])
  const leave = useCallback((): void => {
    if (left.current) return
    left.current = true
    leaveCallPage()
  }, [])
  // A page that stayed to say why the call is over is left by the same press.
  const close = useCallback((cause: string): void => { finish(cause, true); leave() }, [finish, leave])
  // It takes the place of this page, so that going back does not return to a call that is over.
  const openCamera = useCallback((): void => {
    finish('open-camera', true)
    if (left.current) return
    left.current = true
    const path = `/camera/${deviceId}`
    useAppStore.getState().applyIncomingLink(path)
    router.replace(path as Parameters<typeof router.replace>[0])
  }, [deviceId, finish])

  const onStatus = useCallback((status: NativeCallStatus, heard: boolean): void => {
    if (status.state === 'live') answered()
    if (status.state !== 'ended') return
    saysFailure.current = status.failure !== undefined
    // Ended before anybody listened: no end event follows, and the page stays to say why.
    if (!heard) finish(status.end ?? 'ended', false)
    else if (status.end === HUB_TOO_OLD && !toldHubTooOld.current) {
      toldHubTooOld.current = true
      notice({ title: t('v2.call.notOpenedTitle'), message: t('v2.call.endedHubOld') })
    }
  }, [answered, finish, notice, t])
  const native = useNativeCall({
    callId: sound === 'native' && callId !== undefined ? callId : null,
    deviceId,
    onStatus,
  })
  const hearing: CallHearing = sound === 'native' ? { sound, ...native } : { sound }
  const hasFailed = native.status?.failure !== undefined
  useEffect(() => (hasFailed ? holdFailedCallPage(deviceId) : undefined), [hasFailed, deviceId])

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
          if (finish(typeof body['cause'] === 'string' ? body['cause'] : 'ended', false) && !saysFailure.current) leave()
        })
        // Not after the end: nothing would stop it. Only a call the person answered holds the microphone: the route
        // and its id can come from any link.
        if (Platform.OS === 'android' && isOnScreen && !ended.current && isAnsweredCall(callId)) await kit.startRingTalkService(callId, deviceId, null)
      } catch (e) {
        log.warn('ring', 'the call could not reach the ring module', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) })
      }
    })()
    return () => {
      gone = true
      unsubscribe()
    }
  }, [callId, deviceId, finish, isOnScreen, leave])

  // The person going back hangs up. A removal by navigation comes through here; a page only drawn again, and the app
  // going to the background, do not.
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  useEffect(() => {
    const unsubscribe = navigation.addListener('removed', () => { finish('back', true) })
    // The event follows the unmount, so the listener outlives the page by one turn.
    return () => queueMicrotask(unsubscribe)
  }, [navigation, finish])
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined
    // With no page under this one the system would leave the app and remove nothing.
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false
      close('back')
      return true
    })
    return () => back.remove()
  }, [navigation, close])

  // An unmount with no removal ends a call whose sound is the screen's own. A native one goes on: its end is the
  // system's, the back press above or the end of its session (`left-session.ts`).
  useEffect(() => () => { if (sound !== 'native') finish('unmount', true) }, [finish, sound])

  return { over, hearing, served, end, close, openCamera }
}
