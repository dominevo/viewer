/**
 * MediaTile: one camera of a wall over the hub's media connection (planning#1368). The same player as the page of one
 * camera (`use-live-transport.ts`, `MediaPicture.tsx`), on the connection that `wall-seats.ts` gives it. A tile that
 * can have no picture that way says why.
 *
 * A tile of a wall opens by itself. Only a person who pressed play on it wakes a camera that sleeps on its battery, and
 * once. The page of a notification (`wall.own`) is opened by a person, so its opening is that press; a camera that did
 * not wake there is asked again by a button.
 */
import type { LiveViewState } from '@dominevo/ui-library/media-player'
import { type ReactElement, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { type QualityNote, qualityNoteOf, type RecordedNote, type SoundNote } from '../../../src/live/live-notes'
import { emitDeviceLog } from '../embed/device-log'
import type { EmbedTarget } from '../embed/set-device-command'
import { createMediaTimeline, type MediaTimeline } from './media-timeline'
import { MediaPicture } from './MediaPicture'
import { VIEW_OVER } from './page-words'
import { createTileOpening } from './tile-opening'
import { tileWord } from './tile-word'
import { TileNote } from './TileNote'
import { useHeldTarget } from './use-held-target'
import { useLiveTransport } from './use-live-transport'
import type { MediaTalkPlane } from './use-page-talk'
import { useIsViewOver, useWallSeat, type WallMedia } from './use-wall-media'

/** The player's words for a camera on battery that did not wake. */
const ASLEEP: ReadonlySet<string> = new Set(['battery-asleep', 'battery-unavailable'])

/** What the wall asks of a tile on the media connection. */
export interface TileMedia {
  readonly timeline: MediaTimeline
  /** To be called in the touch that asks for it. */
  readonly setMuted: (isMuted: boolean) => void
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
  /** The media connection draws from here. */
  readonly onMedia: () => void
  /** The picture moves. */
  readonly onPlaying: () => void
  /** Filled while the tile is there. */
  readonly mediaRef: RefObject<TileMedia | null>
}

export function MediaTile(props: MediaTileProps): ReactElement {
  const { wall, hubUrl, token, deviceId, isMuted, posterUrl, reconnectSignal, mediaRef, talk, talkNote } = props
  const target = useHeldTarget(props.target, props.isTalking)
  const { media, seats, hostOpensChannels, words } = wall
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const failuresRef = useRef(0)
  const [state, setState] = useState<LiveViewState | null>(null)
  const [note, setNote] = useState<QualityNote | null>(null)
  const [soundNote, setSoundNote] = useState<SoundNote | null>(null)
  const [recordedNote, setRecordedNote] = useState<RecordedNote | null>(null)

  const [opening] = useState(() => createTileOpening(wall, deviceId))
  useLayoutEffect(() => {
    opening.ready()
    opening.transport('media')
    latest.current.onMedia()
  }, [opening])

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
  const { end, controls } = useLiveTransport({
    media,
    hubUrl,
    hostOpensChannels,
    reconnectSignal,
    onEnd: (reason, detail) => {
      opening.trouble(reason)
      latest.current.onSoundBlocked(false)
      emitDeviceLog('transport', 'no live picture here', deviceId, { reason, detail })
    },
  })
  useLayoutEffect(() => {
    mediaRef.current = { timeline, setMuted: controls.setMuted }
    return () => {
      mediaRef.current = null
    }
  }, [mediaRef, timeline, controls])

  const isOver = useIsViewOver(wall)
  const isWanted = end === null && !isOver
  const seat = useWallSeat(seats, deviceId, isWanted)
  // Whoever pressed play, or opened the notification, waits for one picture. What is opened later is nobody's action.
  const [asked, setAsked] = useState(() => (wall.own !== null || props.isAsked() ? reconnectSignal : null))
  /** How often the person asked on this tile. */
  const [again, setAgain] = useState(0)
  const signal = reconnectSignal + again
  const isAsleep = state?.state === 'error' && ASLEEP.has(state.reason)
  const askAgain = (): void => {
    setAgain(again + 1)
    setAsked(signal + 1)
  }

  const holdVideo = (video: HTMLVideoElement | null): void => {
    // First: an element is watched for its first picture once, and in a notification that is the tile's to report.
    latest.current.onVideoElement(video)
    if (video !== null) opening.video(video)
  }

  const why = end ?? tileWord(state, seat, { isThere: seats.isHubThere, isOld: media.isHubOld() }, note, soundNote, recordedNote)
  const word = isOver ? VIEW_OVER : why
  // The person has just pressed for it. Of a view that is over there is nothing else to say.
  const text = (isOver ? null : talkNote) ?? (word === null ? null : (words[word] ?? word))
  return (
    <div className="relative w-full h-full">
      {seat.kind === 'link' && isWanted ? (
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
          reconnectSignal={signal}
          isAsked={asked === signal}
          isMuted={isMuted}
          {...(posterUrl === undefined ? {} : { posterUrl })}
          onVideoElement={holdVideo}
          onSession={opening.session}
          onState={(next) => {
            setState(next)
            if (next.state !== 'playing') return
            latest.current.onPlaying()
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
      {text === null ? null : (
        <TileNote
          text={text}
          isAboveButtons={wall.own !== null}
          {...(wall.own !== null && isWanted && isAsleep ? { action: { label: words.retry ?? '', onPress: askAgain } } : {})}
        />
      )}
    </div>
  )
}
