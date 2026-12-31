/**
 * The call screen whose sound is the system call's, over the hub's live protocol (planning#1756). The screen shows the
 * picture, muted, asks for no microphone and takes no audio; its button opens and closes the native one. It opens no
 * talk of its own, also in a binary that cannot carry the sound: that one says so.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { Linking } from 'react-native'

import { nativeCallKey } from '../call/call-sound.js'
import type { CallHearing } from '../call/use-system-call.js'
import { log } from '../lib/logger.js'
import { talkNoteKey, type TalkNote } from '../live/talk-notes.js'
import { PinnedHubProtocol } from '../live/pinned-hub-protocol.js'
import type { CallScreenProps } from '../shell/contributions.js'
import { CallFrame, useCallCamera, type CallMicButton } from './CallFrame.js'

/** Native's words for a talk it refused, as the notes of a talk. */
const REFUSALS: Readonly<Record<string, TalkNote>> = { busy: 'talk-busy', camera: 'talk-camera', 'camera-asleep': 'talk-asleep' }

type NativeHearing = Extract<CallHearing, { readonly sound: 'native' | 'needs-update' }>

export type NativeSoundCallProps = CallScreenProps & { readonly hearing: NativeHearing }

export function NativeSoundCall({ deviceId, callId, close, openCamera, hearing }: NativeSoundCallProps): React.JSX.Element {
  const { t } = useTranslation()
  const view = useCallCamera(deviceId)
  const status = hearing.sound === 'native' ? hearing.status : null
  const refusal = hearing.sound === 'native' ? hearing.refusal : null

  const words = (): string => {
    if (hearing.sound === 'needs-update') return t('v2.call.needsUpdate')
    if (refusal !== null && status?.state === 'live') return t(talkNoteKey(REFUSALS[refusal] ?? 'talk-failed'))
    return t(nativeCallKey(status, view.camera === null || view.hasTwoWayAudio))
  }

  const press = (): void => {
    if (hearing.sound !== 'native' || status === null || callId === undefined) return
    hearing.forgetRefusal()
    const failed = (e: unknown): void => {
      log.warn('ring', 'the microphone button did nothing', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) })
    }
    if (status.microphoneDenied) {
      void Linking.openSettings().catch(failed)
      return
    }
    void import('dominevo-push-kit').then((kit) => kit.setRingMuted(callId, !status.muted)).catch(failed)
  }

  const failed = status?.state === 'ended' && status.failure !== undefined

  const mic: CallMicButton | null =
    hearing.sound === 'native' && view.hasTwoWayAudio && status?.state !== 'ended'
      ? {
          busy: status === null,
          label: status === null || status.muted || status.microphoneDenied ? t('v2.call.unmuteMic') : t('v2.call.muteMic'),
          onPress: press,
        }
      : null

  return (
    <PinnedHubProtocol.Provider value>
      <CallFrame
        deviceId={deviceId}
        view={view}
        status={words()}
        muted
        mic={mic}
        close={close}
        openCamera={failed ? openCamera : undefined}
      />
    </PinnedHubProtocol.Provider>
  )
}
