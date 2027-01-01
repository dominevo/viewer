/**
 * use-page-talk: the talk button of a page, whichever way its picture comes. A view on the hub's media connection talks
 * over that connection and never over another one (planning#1368); a view on WebRTC talks as it always did. One talker
 * at a time across both.
 */
import type { AskForTalkSession, TalkOptions } from '@dominevo/ui-library/media-player'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { emitDeviceLog } from '../embed/device-log'
import { pageSound } from '../embed/page-sound'
import { type MicState, useExclusiveIntercom } from '../embed/use-exclusive-intercom'
import { MediaTalks, type TalkTrouble } from './media-talks'
import { createTalkSessionRequest } from './talk-session-request'

/** What a view on the media connection needs to talk. */
export interface MediaTalkPlane {
  readonly talks: MediaTalks
  readonly options: TalkOptions
}

export interface PageTalkInput {
  readonly hubUrl: string
  /** The login the page has now. */
  readonly token: string
  /** Which way the pictures of this page come. */
  readonly isOnMedia: boolean
  /** What the hub said last that it can do. `null`: nothing is known. */
  readonly features: (hubUrl: string) => readonly string[] | null
  /** A camera without a view is getting one when it is talked to. Read once. */
  readonly isViewComing?: boolean
}

export interface PageTalk {
  readonly activeMicId: number | null
  readonly micState: MicState
  /** Of the media connection only: WebRTC has no words for it. */
  readonly trouble: TalkTrouble | null
  /** Both are to be called in the touch itself. */
  readonly toggleMic: (deviceId: number) => void
  /** `null`: nobody talks. */
  readonly setActiveMic: (deviceId: number | null) => void
  readonly plane: MediaTalkPlane
}

export function usePageTalk(input: PageTalkInput): PageTalk {
  const webrtc = useExclusiveIntercom()
  const latest = useRef({ input, webrtc })
  useLayoutEffect(() => {
    latest.current = { input, webrtc }
  })
  const isViewComing = input.isViewComing === true
  const [talks] = useState(
    () =>
      new MediaTalks(
        (msg, deviceId, data) => emitDeviceLog('talk', msg, deviceId, data),
        () => isViewComing,
      ),
  )
  // The player keeps the one it was mounted with, so the login is read for each request.
  const askForSession = useCallback<AskForTalkSession>((ask) => {
    const { hubUrl } = latest.current.input
    return createTalkSessionRequest({
      hubUrl,
      token: () => latest.current.input.token,
      features: () => latest.current.input.features(hubUrl),
    })(ask)
  }, [])
  const plane = useMemo((): MediaTalkPlane => ({ talks, options: { askForSession } }), [talks, askForSession])
  const media = useSyncExternalStore(talks.subscribe, talks.state)
  useEffect(() => () => talks.release(), [talks])

  // A press that changes nothing else must still be followed by the reading below.
  const [, setPresses] = useState(0)
  const setActiveMic = useCallback(
    (deviceId: number | null): void => {
      const now = latest.current
      // Before the microphone is asked for, in the same touch.
      if (deviceId !== null) {
        pageSound().talk(true)
        setPresses((n) => n + 1)
      }
      if (deviceId === null) {
        talks.release()
        now.webrtc.setActiveMic(null)
      } else if (now.input.isOnMedia) {
        if (talks.state().activeId === deviceId) return
        now.webrtc.setActiveMic(null)
        talks.press(deviceId)
      } else {
        talks.release()
        now.webrtc.setActiveMic(deviceId)
      }
    },
    [talks],
  )
  const toggleMic = useCallback(
    (deviceId: number): void => {
      const isActive = talks.state().activeId === deviceId || latest.current.webrtc.activeMicId === deviceId
      setActiveMic(isActive ? null : deviceId)
    },
    [talks, setActiveMic],
  )

  const isMedia = media.micState !== 'idle'
  const activeMicId = isMedia ? media.activeId : webrtc.activeMicId
  // After every render: a press that came to nothing leaves `activeMicId` as it was.
  useEffect(() => pageSound().talk(activeMicId !== null))
  useEffect(() => () => pageSound().talk(false), [])

  return {
    activeMicId,
    micState: isMedia ? media.micState : webrtc.micState,
    trouble: media.trouble,
    toggleMic,
    setActiveMic,
    plane,
  }
}
