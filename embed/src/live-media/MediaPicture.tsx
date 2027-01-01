/**
 * MediaPicture: the camera's picture over the hub's media connection, in the place of the WebRTC player and with the
 * same news for the page: the state, the element, the profile served, and the once-a-second numbers.
 */
import {
  type ClimbReport,
  type ClipNews,
  type HubLink,
  type LiveSession,
  type LiveViewState,
  measureLink,
  MediaLivePlayer,
  type OpenedPicture,
  type Trouble,
} from '@dominevo/ui-library/media-player'
import { type ReactElement, useEffect, useLayoutEffect, useRef } from 'react'
import { type SoundNote, soundNoteOf } from '../../../src/live/live-notes'
import type { StreamDebugSample } from '../../../src/live/stream-debug-sample'
import type { EmbedTarget } from '../embed/set-device-command'
import { pageSound } from '../embed/page-sound'
import { countOf, mediaSample } from './media-sample'
import type { MediaTimeline } from './media-timeline'
import type { PageMedia } from './page-media'
import { createSoundLines, type SoundLines } from './sound-lines'
import type { LiveTransportControls } from './use-live-transport'
import type { MediaTalkPlane } from './use-page-talk'

const SAMPLE_EVERY_MS = 1_000

export interface MediaPictureProps {
  readonly link: HubLink
  readonly hubUrl: string
  readonly media: PageMedia
  readonly controls: Pick<LiveTransportControls, 'holdSession' | 'left'>
  /** Live, a recording or a clip: where the view starts, what is asked of it, and its news. */
  readonly timeline: MediaTimeline
  /** A clip that a provider keeps. A wall has none. */
  readonly onClip?: (news: ClipNews) => void
  readonly talk: MediaTalkPlane
  readonly deviceId: number
  readonly target: EmbedTarget
  /** For the measurement of the link only. */
  readonly token: string
  readonly posterUrl?: string
  readonly reconnectSignal: number
  /** A person asked for the opening, or for the last `reconnectSignal`. Otherwise a sleeping camera is left asleep. */
  readonly isAsked: boolean
  readonly isMuted: boolean
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: LiveSession | null) => void
  readonly onState: (state: LiveViewState) => void
  readonly onServed: (picture: OpenedPicture) => void
  readonly onClimb: (report: ClimbReport) => void
  readonly onTrouble: (trouble: Trouble) => void
  /** Why nothing is heard although it was asked for. */
  readonly onSoundNote: (note: SoundNote | null) => void
  /** Whether the camera has sound, heard or not. `null`: the hub has not said. */
  readonly onSoundThere?: (isThere: boolean | null) => void
  /** One log line of the sound. */
  readonly onSoundLine: (data: Readonly<Record<string, unknown>>) => void
  /** Without it nothing is counted. */
  readonly onSample?: (sample: StreamDebugSample) => void
}

export function MediaPicture(props: MediaPictureProps): ReactElement {
  const { link, hubUrl, media, controls, timeline, talk, deviceId, target, token, posterUrl, reconnectSignal, isAsked } = props
  const { isMuted, onVideoElement, onSession, onState, onServed, onClimb, onTrouble, onSoundNote } = props
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const sessionRef = useRef<LiveSession | null>(null)
  const pictureRef = useRef<OpenedPicture | null>(null)
  const onSample = useRef(props.onSample)
  useEffect(() => {
    onSample.current = props.onSample
  })

  const isSampled = props.onSample !== undefined
  useEffect(() => {
    if (!isSampled) return undefined
    let before = videoRef.current === null ? null : countOf(videoRef.current, Date.now())
    const timer = window.setInterval(() => {
      const video = videoRef.current
      if (video === null || video.videoWidth === 0) return
      const now = countOf(video, Date.now())
      if (before !== null) {
        const codec = sessionRef.current?.shownCodec ?? null
        onSample.current?.(mediaSample(video, codec, pictureRef.current, before, now))
      }
      before = now
    }, SAMPLE_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [isSampled])

  const soundLine = useRef(props.onSoundLine)
  useEffect(() => {
    soundLine.current = props.onSoundLine
  })
  const soundLines = useRef<SoundLines | null>(null)
  // Ahead of the player's own effect, which already has news.
  useLayoutEffect(() => {
    const lines = createSoundLines((data) => soundLine.current(data))
    soundLines.current = lines
    return lines.dispose
  }, [])

  // An effect ends after its element left the page, so the page finds the small window gone.
  useEffect(
    () => () => {
      media.pictureGone()
      pageSound().refresh()
    },
    [media],
  )

  return (
    <MediaLivePlayer
      link={link}
      camera={deviceId}
      start={timeline.start()}
      onTimeline={timeline.news}
      {...(props.onClip === undefined ? {} : { onClip: props.onClip })}
      quality={target.kind === 'adaptive' ? 'auto' : target.profile}
      measureLink={() => measureLink(hubUrl, token)}
      answers={media.answers}
      talk={talk.options}
      onTalk={(news) => talk.talks.news(deviceId, news)}
      reconnectSignal={reconnectSignal}
      isAsked={isAsked}
      isMuted={isMuted}
      className="w-full h-full"
      {...(posterUrl === undefined ? {} : { posterUrl })}
      onVideoElement={(video) => {
        videoRef.current = video
        onVideoElement(video)
      }}
      onSession={(session) => {
        sessionRef.current = session
        controls.holdSession(session)
        timeline.hold(session)
        talk.talks.hold(deviceId, session?.talk ?? null)
        onSession(session)
      }}
      onState={onState}
      onServed={(picture) => {
        pictureRef.current = picture
        onServed(picture)
      }}
      onClimb={onClimb}
      onTrouble={onTrouble}
      onSound={(news) => {
        soundLines.current?.news(news)
        onSoundNote(soundNoteOf(news, media.hub.of(hubUrl)))
        props.onSoundThere?.(news.isThere)
      }}
      onHandOver={controls.left}
    />
  )
}
