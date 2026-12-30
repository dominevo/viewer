/**
 * The call screen whose sound and talk are the live page's, on the hub's live protocol (planning#1756): the chosen
 * protocol, where native knows no call. The page's microphone is closed until the button. Nothing is opened over WebRTC.
 */
import React, { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { configureForIntercom, configureForPlayback } from '../audio/audio-session.js'
import { log } from '../lib/logger.js'
import { PinnedHubProtocol } from '../live/pinned-hub-protocol.js'
import { talkErrorKey } from '../live/talk-notes.js'
import { usePageIntercom, type PageTalkAudio } from '../live/use-page-intercom.js'
import type { CallScreenProps } from '../shell/contributions.js'
import { CallFrame, useCallCamera } from './CallFrame.js'
import { useSystemMute } from './use-system-mute.js'

/** The sound session of a talk under a live call: taken for the talk, given back only when the call is over. */
function useCallTalkAudio(deviceId: number): PageTalkAudio {
  const audio = useMemo(() => {
    const failed = (e: unknown): void =>
      log.warn('ring', 'the sound session of the call', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) })
    return {
      prepare: () => configureForIntercom().catch(failed),
      done: () => undefined,
      over: () => void configureForPlayback().catch(failed),
    }
  }, [deviceId])
  useEffect(() => audio.over, [audio])
  return audio
}

export function PageSoundCall({ deviceId, callId, close }: CallScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const view = useCallCamera(deviceId)
  const { camera, hasTwoWayAudio } = view
  const { isThere, controller } = usePageIntercom(deviceId, useCallTalkAudio(deviceId))
  const { talking, busy, error, toggle } = controller
  useSystemMute(deviceId, callId, controller)

  const status = error
    ? t(talkErrorKey(error))
    : camera !== null && !hasTwoWayAudio
      ? t('v2.call.listenOnly')
      : talking
        ? t('v2.call.talking')
        : busy
          ? t('v2.call.connecting')
          : t('v2.call.micOff')

  return (
    <PinnedHubProtocol.Provider value>
      <CallFrame
        deviceId={deviceId}
        view={view}
        status={status}
        muted={false}
        mic={hasTwoWayAudio ? { busy: busy || !isThere, label: talking ? t('v2.call.muteMic') : t('v2.call.unmuteMic'), onPress: toggle } : null}
        close={close}
      />
    </PinnedHubProtocol.Provider>
  )
}
