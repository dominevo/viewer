/**
 * MediaTile: one camera of a wall over the hub's media connection (planning#1368). The same player as the page of one
 * camera (`use-live-transport.ts`, `MediaPicture.tsx`), on the connection that `wall-seats.ts` gives it. For what that
 * player does not have, the tile goes to the WebRTC player it always had.
 *
 * A tile opens by itself. Only a person who pressed play on it wakes a camera that sleeps on its battery, and once.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'
import { type ReactElement, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type QualityNote, qualityNoteOf, type RecordedNote, type SoundNote } from '../../../src/live/live-notes'
import { emitDeviceLog } from '../embed/device-log'
import type { EmbedTarget } from '../embed/set-device-command'
import type { RecordedTrackSession } from '../playback/recorded-track-session.js'
import { GRID_TILE_PLAYBACK_PROFILE } from '../playback/grid-tile-playback.js'
import { type CarriedCommand, commandsTo } from './carried-commands'
import { createMediaTimeline, type MediaTimeline } from './media-timeline'
import { MediaPicture } from './MediaPicture'
import { createTileOpening } from './tile-opening'
import { tileWord } from './tile-word'
import { TileNote } from './TileNote'
import { useHeldTarget } from './use-held-target'
import { type LiveTransportControls, useLiveTransport } from './use-live-transport'
import type { MediaTalkPlane } from './use-page-talk'
import { useWallSeat, type WallMedia } from './use-wall-media'

export interface TileTransport extends LiveTransportControls<RecordedTrackSession> {
  /** `null`: the tile is on WebRTC. */
  readonly media: () => MediaTimeline | null
}

/** What the tile's WebRTC player needs to know of the one before it. */
export interface TakenOver {
  /** The picture to begin with. */
  readonly posterUrl: string | undefined
  readonly onPeerConnection: (peer: RTCPeerConnection) => void
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onControlChannel: (channel: RTCDataChannel) => void
  readonly onServedProfile: (profile: string) => void
}

export interface MediaTileProps {
  readonly wall: WallMedia
  readonly hubUrl: string
  readonly token: string
  readonly deviceId: number
  readonly target: EmbedTarget
  readonly isMuted: boolean
  readonly talk: MediaTalkPlane
  /** A person talks through this camera. */
  readonly isTalking: boolean
  /** Why talking came to nothing just now, in the viewer's language. */
  readonly talkNote: string | null
  /** The browser waits for a touch before it lets the sound out. */
  readonly onSoundBlocked: (isBlocked: boolean) => void
  readonly posterUrl: string | undefined
  readonly reconnectSignal: number
  /** A person pressed play on this tile just now. */
  readonly isAsked: () => boolean
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onPeerConnection: (peer: RTCPeerConnection) => void
  readonly onControlChannel: (channel: RTCDataChannel) => void
  /** The media connection draws from here. */
  readonly onMedia: () => void
  /** For the timeline: its commands wait here until the player that can do them is up. */
  readonly transportRef: RefObject<TileTransport | null>
  readonly run: (command: CarriedCommand<RecordedTrackSession>) => boolean
  readonly renderWebrtc: (taken: TakenOver) => ReactElement
}

export function MediaTile(props: MediaTileProps): ReactElement {
  const [round, setRound] = useState(0)
  return <Round key={round} {...props} onSmallAgain={() => setRound((before) => before + 1)} />
}

function Round(props: MediaTileProps & { readonly onSmallAgain: () => void }): ReactElement {
  const { wall, hubUrl, token, deviceId, isMuted, posterUrl, reconnectSignal, transportRef, talk, talkNote } = props
  const target = useHeldTarget(props.target, props.isTalking)
  const { media, seats, hostOpensChannels, words } = wall
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const failuresRef = useRef(0)
  const [state, setState] = useState<LiveViewState | null>(null)
  const [note, setNote] = useState<QualityNote | null>(null)
  const [soundNote, setSoundNote] = useState<SoundNote | null>(null)
  const [recordedNote, setRecordedNote] = useState<RecordedNote | null>(null)
  const [isTooLarge, setTooLarge] = useState(false)

  const [opening] = useState(() => createTileOpening(wall, deviceId))
  useLayoutEffect(() => opening.ready(), [opening])

  // The wall has one timeline for all its cameras, and asks no tile where it is.
  const [timeline] = useState(() =>
    createMediaTimeline({
      startMs: null,
      hears: {
        state: () => undefined,
        shows: () => undefined,
        position: () => undefined,
        scrubDrawn: () => undefined,
        stepRefused: () => undefined,
        note: setRecordedNote,
        notDone: (what, reason, data) =>
          emitDeviceLog('recorded:session', 'recording not shown', deviceId, { what, reason, ...data }),
      },
    }),
  )
  const { kind, still, controls, missing } = useLiveTransport<RecordedTrackSession>({
    media,
    hubUrl,
    hostOpensChannels,
    opensOnClip: false,
    target,
    video: () => videoRef.current,
    run: props.run,
    standing: () => commandsTo(timeline.place(), deviceId, GRID_TILE_PLAYBACK_PROFILE),
    onTransport: (to, reason, { detail, opening: report }) => {
      opening.transport(to, reason)
      if (reason === null) return
      setTooLarge(reason === 'automatic-quality')
      latest.current.onSoundBlocked(false)
      emitDeviceLog('transport', 'live picture over WebRTC', deviceId, {
        reason,
        detail,
        hadPicture: report?.drawnMs != null,
      })
    },
  })
  useLayoutEffect(() => {
    transportRef.current = { ...controls, media: () => (controls.isMedia() ? timeline : null) }
    return () => {
      transportRef.current = null
    }
  }, [transportRef, controls, timeline])

  // It left for its size alone, and is a small one again, or the hub was updated.
  const isBack = kind === 'webrtc' && isTooLarge && missing === null
  useEffect(() => {
    if (isBack) latest.current.onSmallAgain()
  }, [isBack])

  const seat = useWallSeat(seats, deviceId, kind === 'media')
  // Whoever pressed play waits for one picture. What is opened later is nobody's action.
  const [asked, setAsked] = useState(() => (props.isAsked() ? reconnectSignal : null))

  useLayoutEffect(() => {
    if (kind === 'media') latest.current.onMedia()
  }, [kind])
  const { onTransport } = wall
  useLayoutEffect(() => {
    onTransport(deviceId, kind)
    return () => onTransport(deviceId, null)
  }, [onTransport, deviceId, kind])

  // Kept: the WebRTC player begins again when it is given another function.
  const [taken] = useState(
    (): Omit<TakenOver, 'posterUrl'> => ({
      onPeerConnection: (peer) => {
        opening.webrtc(peer)
        latest.current.onPeerConnection(peer)
      },
      onVideoElement: (video) => {
        videoRef.current = video
        if (video !== null) opening.video(video)
        latest.current.onVideoElement(video)
      },
      onControlChannel: (channel) => {
        latest.current.onControlChannel(channel)
        controls.channelUp(channel)
      },
      onServedProfile: opening.servedProfile,
    }),
  )
  if (kind === 'webrtc') return props.renderWebrtc({ ...taken, posterUrl: still ?? posterUrl })

  const word = tileWord(state, seat, seats.isHubThere, note, soundNote, recordedNote)
  // The person has just pressed for it.
  const text = talkNote ?? (word === null ? null : (words[word] ?? word))
  return (
    <div className="relative w-full h-full">
      {seat.kind === 'link' ? (
        <MediaPicture
          link={seat.link}
          hubUrl={hubUrl}
          media={media}
          controls={controls}
          timeline={timeline}
          talk={talk}
          deviceId={deviceId}
          target={target}
          token={token}
          reconnectSignal={reconnectSignal}
          isAsked={asked === reconnectSignal}
          isMuted={isMuted}
          {...(posterUrl === undefined ? {} : { posterUrl })}
          onVideoElement={taken.onVideoElement}
          onSession={opening.session}
          onState={(next) => {
            setState(next)
            if (next.state !== 'playing') return
            setAsked(null)
            seats.look(deviceId)
            if (failuresRef.current === 0) return
            emitDeviceLog('transport', 'live picture is back', deviceId, { failures: failuresRef.current })
            failuresRef.current = 0
          }}
          onTrouble={(trouble) => {
            failuresRef.current = trouble.failures
            opening.trouble(trouble.reason)
            emitDeviceLog('transport', 'live picture failed, trying again', deviceId, { ...trouble })
            if (trouble.reason === 'busy') seats.look(deviceId)
          }}
          onServed={({ served, reduced }) => {
            setNote(qualityNoteOf(reduced))
            opening.sessionConnected()
            if (served !== null) opening.servedProfile(served)
          }}
          onClimb={() => undefined}
          onSoundNote={(next) => {
            setSoundNote(next)
            props.onSoundBlocked(next === 'sound-blocked')
          }}
          onSoundLine={(data) => emitDeviceLog('live-audio', 'sound after unmute', deviceId, data)}
        />
      ) : posterUrl === undefined ? null : (
        <img src={posterUrl} alt="" className="absolute inset-0 w-full h-full object-contain pointer-events-none" />
      )}
      {text === null ? null : <TileNote text={text} />}
    </div>
  )
}
