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
 * With the hub's live protocol the sound is the system call's, not this screen's (`NativeSoundCall.tsx`), or the live
 * page's where native knows no call (`PageSoundCall.tsx`).
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { talkErrorKey } from '../live/talk-notes.js'
import { useIntercom } from '../live/use-intercom.js'
import type { CallScreenProps } from '../shell/contributions.js'
import { isAnsweredCall } from '../call/answered-ring.js'
import { CallFrame, useCallCamera } from './CallFrame.js'
import { NativeSoundCall } from './NativeSoundCall.js'
import { PageSoundCall } from './PageSoundCall.js'
import { useSystemMute } from './use-system-mute.js'

export function CallScreen(props: CallScreenProps): React.JSX.Element {
  // Which one is fixed for the call: none ever turns into another.
  if (props.hearing === undefined || props.hearing.sound === 'webrtc') return <OwnSoundCall {...props} />
  if (props.hearing.sound === 'page') return <PageSoundCall {...props} />
  return <NativeSoundCall {...props} hearing={props.hearing} />
}

/** The screen listens and talks itself, over WebRTC. */
function OwnSoundCall({ deviceId, callId, close }: CallScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const view = useCallCamera(deviceId)
  const { camera, hasTwoWayAudio } = view

  const { talking, busy, error: talkError, toggle } = useIntercom(deviceId, isAnsweredCall(callId))

  useSystemMute(deviceId, callId, { talking, busy, error: talkError, toggle })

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
