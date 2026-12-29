/**
 * MediaPicture: the camera's picture over the hub's media connection, in the place of the WebRTC player and with the
 * same news for the page: the state, the element, the profile served, and the once-a-second numbers.
 */
import {
  type ClimbReport,
  type HubLink,
  type LiveSession,
  type LiveViewState,
  measureLink,
  MediaLivePlayer,
  type OpenedPicture,
  type Trouble,
} from '@dominevo/ui-library/media-player'
import { type ReactElement, useEffect, useRef } from 'react'
import type { StreamDebugSample } from '../../../src/live/stream-debug-sample'
import type { EmbedTarget } from '../embed/set-device-command'
import { countOf, mediaSample } from './media-sample'
import type { PageMedia } from './page-media'
import type { LiveTransportControls } from './use-live-transport'

const SAMPLE_EVERY_MS = 1_000

interface MediaPictureProps<S> {
  readonly link: HubLink
  readonly hubUrl: string
  readonly media: PageMedia
  readonly controls: LiveTransportControls<S>
  readonly deviceId: number
  readonly target: EmbedTarget
  /** For the measurement of the link only. */
  readonly token: string
  readonly posterUrl?: string
  readonly reconnectSignal: number
  /** A person asked for the opening, or for the last `reconnectSignal`. Otherwise a sleeping camera is left asleep. */
  readonly isAsked: boolean
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: LiveSession | null) => void
  readonly onState: (state: LiveViewState) => void
  readonly onServed: (picture: OpenedPicture) => void
  readonly onClimb: (report: ClimbReport) => void
  readonly onTrouble: (trouble: Trouble) => void
  /** Without it nothing is counted. */
  readonly onSample?: (sample: StreamDebugSample) => void
}

export function MediaPicture<S>(props: MediaPictureProps<S>): ReactElement {
  const { link, hubUrl, media, controls, deviceId, target, token, posterUrl, reconnectSignal, isAsked } = props
  const { onVideoElement, onSession, onState, onServed, onClimb, onTrouble } = props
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

  // An effect ends after its element left the page, so the page finds the small window gone.
  useEffect(() => () => media.pictureGone(), [media])

  return (
    <MediaLivePlayer
      link={link}
      camera={deviceId}
      quality={target.kind === 'adaptive' ? 'auto' : target.profile}
      measureLink={() => measureLink(hubUrl, token)}
      answers={media.answers}
      reconnectSignal={reconnectSignal}
      isAsked={isAsked}
      className="w-full h-full"
      {...(posterUrl === undefined ? {} : { posterUrl })}
      onVideoElement={(video) => {
        videoRef.current = video
        onVideoElement(video)
      }}
      onSession={(session) => {
        sessionRef.current = session
        controls.holdSession(session)
        onSession(session)
      }}
      onState={onState}
      onServed={(picture) => {
        pictureRef.current = picture
        onServed(picture)
      }}
      onClimb={onClimb}
      onTrouble={onTrouble}
      onHandOver={controls.left}
    />
  )
}
