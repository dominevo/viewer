/**
 * CallScreen — the answered doorbell call (planning#972).
 *
 * The layout is NOT designed yet (co-designed with the operator). It is the smallest screen that carries
 * the chain — a ring answered in the system call UI lands here on the camera's
 * live picture listen only, the microphone off until the user turns it on — and the real one is co-designed with
 * the operator. Everything on it is an existing piece: `LiveView` (the same
 * WebRTC session as the camera screen), `useIntercom` (the talk session), the
 * shared `ScreenHeader` and the kit `Button`. The route draws it through `call/CallPlace.tsx`, which
 * owns the call itself: its end, its audio claim and what the hub is told.
 *
 * With the hub's live protocol the sound is the system call's, not this screen's (`NativeSoundCall.tsx`).
 */
import React, { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { log } from '../lib/logger.js'
import { talkErrorKey } from '../live/talk-notes.js'
import { useIntercom } from '../live/use-intercom.js'
import type { CallScreenProps } from '../shell/contributions.js'
import { isAnsweredCall } from '../call/answered-ring.js'
import { ringMuteToAssert, systemMuteNeedsToggle } from '../live/talk-toggle.js'
import { CallFrame, useCallCamera } from './CallFrame.js'
import { NativeSoundCall } from './NativeSoundCall.js'

export function CallScreen(props: CallScreenProps): React.JSX.Element {
  // Which of the two is fixed for the call: neither ever turns into the other.
  return props.hearing === undefined || props.hearing.sound === 'webrtc' ? (
    <OwnSoundCall {...props} />
  ) : (
    <NativeSoundCall {...props} hearing={props.hearing} />
  )
}

/** The screen listens and talks itself, over WebRTC. */
function OwnSoundCall({ deviceId, callId, close }: CallScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const view = useCallCamera(deviceId)
  const { camera, hasTwoWayAudio } = view

  const { talking, busy, error: talkError, toggle } = useIntercom(deviceId, isAnsweredCall(callId))

  // The live state of the talk session, readable from a callback that must not re-subscribe.
  const talkingRef = useRef(talking)
  const toggleRef = useRef(toggle)
  useEffect(() => {
    talkingRef.current = talking
    toggleRef.current = toggle
  }, [talking, toggle])

  // The mute button of the system call UI. The rest of the system's side is the place's (`call/use-system-call.ts`).
  useEffect(() => {
    let gone = false
    let unsubscribe = (): void => undefined
    void import('dominevo-push-kit')
      .then((kit) => {
        if (gone || !kit.isRingAvailable) return
        unsubscribe = kit.onRingEvent('onRingMuted', (body) => {
          if (callId === undefined || body['callId'] !== callId || typeof body['muted'] !== 'boolean') return
          if (systemMuteNeedsToggle({ micLive: talkingRef.current, systemMuted: body['muted'] })) toggleRef.current()
        })
      })
      .catch((e: unknown) => log.warn('ring', 'call screen could not reach the ring module', { deviceId, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      gone = true
      unsubscribe()
    }
  }, [callId, deviceId])

  // The microphone is off at the answer: listen only, talk on demand with the mic button (or the system mute).
  // The system call UI is told the app's mute state, so its button always shows the truth; an echo is ignored above.
  // It re-asserts when a start settles (busy true to false): a system report swallowed while starting, or a start
  // that failed, would otherwise leave the system UI unmuted over a dead microphone.
  const muteToAssert = ringMuteToAssert({ talking, busy })
  useEffect(() => {
    if (callId === undefined || !isAnsweredCall(callId) || muteToAssert === null) return
    void import('dominevo-push-kit')
      .then((kit) => kit.setRingMuted(callId, muteToAssert))
      .catch((e: unknown) => log.warn('ring', 'mute sync failed', { deviceId, error: e instanceof Error ? e.message : String(e) }))
  }, [callId, deviceId, muteToAssert, talkError])

  const status = talkError
    ? t(talkErrorKey(talkError))
    : camera !== null && !hasTwoWayAudio
      ? t('v2.call.listenOnly')
      : talking
        ? t('v2.call.talking')
        : busy
          ? t('v2.call.connecting')
          : t('v2.call.micOff')

  return (
    <CallFrame
      deviceId={deviceId}
      view={view}
      status={status}
      muted={false}
      mic={hasTwoWayAudio ? { busy, label: talking ? t('v2.call.muteMic') : t('v2.call.unmuteMic'), onPress: toggle } : null}
      close={close}
    />
  )
}
