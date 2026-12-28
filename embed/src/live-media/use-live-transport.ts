/**
 * use-live-transport: which player a camera's live picture comes from (planning#1368). One of two, never both: the
 * hub's media connection (`MediaPicture`), or the WebRTC player. A view goes from the first to the second at most once,
 * by itself, and stays there until the camera is opened again.
 *
 * It is on WebRTC from the start when the host did not offer the media connection, and then nothing here has any
 * effect. When it was offered, every reason not to use it is told to the host.
 */
import type { FallbackReason, HubLink, LiveSession, OpeningReport } from '@dominevo/ui-library/media-player'
import { useLayoutEffect, useRef, useState } from 'react'
import type { LiveTransportKind } from '../../../src/live/live-open-report'
import { type CarriedCommand, isGoLive, isStray, withCommand } from './carried-commands'
import { lastPictureOf } from './last-picture'
import { canReach, type PageMedia } from './page-media'

export interface LiveTransportInput<S> {
  /** `null`: the host did not offer the media connection. */
  readonly media: PageMedia | null
  readonly hubUrl: string
  readonly opensInRecorded: boolean
  readonly opensMuted: boolean
  readonly video: () => HTMLVideoElement | null
  /** Hands a command to the control channel, once that is open. */
  readonly run: (command: CarriedCommand<S>) => boolean
  /** What carries the picture, first and after a change. Not said when it was never a question. */
  readonly onTransport: (transport: LiveTransportKind, fallback: FallbackReason | null, about: LeaveReport) => void
}

export interface LeaveReport {
  readonly detail: string | null
  readonly opening: OpeningReport | null
}

interface Choice {
  readonly kind: LiveTransportKind
  readonly link: HubLink | null
  readonly why: FallbackReason | null
  /** The picture it was left with. */
  readonly still: string | null
}

export interface LiveTransport<S> extends Pick<Choice, 'kind' | 'link' | 'still'> {
  readonly controls: LiveTransportControls<S>
}

/** Stable for the life of the player: for callbacks that are made once. */
export interface LiveTransportControls<S> {
  readonly isMedia: () => boolean
  readonly holdSession: (session: LiveSession | null) => void
  /** The viewer wants what only WebRTC has. No effect there. */
  readonly leave: (reason: FallbackReason, detail?: string | null) => void
  /** The media player gave up, or was told to. */
  readonly left: (reason: FallbackReason, detail: string | null, opening: OpeningReport | null) => void
  /** Whether the command means nothing now: nothing at all may come of it. */
  readonly ignores: (what: string) => boolean
  /** @returns whether the command waits here. `false`: hand it to the control channel, as always. */
  readonly carry: (command: CarriedCommand<S>) => boolean
  readonly channelUp: (channel: Pick<RTCDataChannel, 'readyState' | 'addEventListener'>) => void
}

function openingChoice<S>(input: LiveTransportInput<S>): Choice {
  const { media, hubUrl, opensInRecorded, opensMuted } = input
  const webrtc = (why: FallbackReason | null): Choice => ({ kind: 'webrtc', link: null, why, still: null })
  if (media === null) return webrtc(null)
  if (opensInRecorded) return webrtc('command')
  if (!opensMuted) return webrtc('sound')
  if (!canReach(hubUrl)) return webrtc('insecure-address')
  return { kind: 'media', link: media.linkTo(hubUrl), why: null, still: null }
}

export function useLiveTransport<S>(input: LiveTransportInput<S>): LiveTransport<S> {
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [choice, setChoice] = useState(() => openingChoice(input))
  const [controls] = useState((): LiveTransportControls<S> => {
    let kind = choice.kind
    let session: LiveSession | null = null
    /** `null`: commands go straight to the control channel. */
    let held: readonly CarriedCommand<S>[] | null = kind === 'media' ? [] : null

    const left: LiveTransportControls<S>['left'] = (why, detail, opening) => {
      if (kind === 'webrtc') return
      kind = 'webrtc'
      const still = opening?.drawnMs == null ? null : lastPictureOf(latest.current.video())
      latest.current.onTransport('webrtc', why, { detail, opening })
      setChoice({ kind, link: null, why, still })
    }
    const leave: LiveTransportControls<S>['leave'] = (reason, detail = null) => {
      if (kind === 'webrtc') return
      if (session === null) left(reason, detail, null)
      else session.handOver(reason, detail)
    }
    const giveHeld = (): void => {
      const commands = held
      held = null
      commands?.forEach((command) => latest.current.run(command))
    }
    return {
      isMedia: () => kind === 'media',
      holdSession: (next) => {
        session = next
      },
      leave,
      left,
      ignores: (what) => held !== null && isStray(held, what),
      carry: (command) => {
        if (held === null) return false
        held = withCommand(held, command)
        if (!isGoLive(command.what)) leave('command', command.what)
        return true
      },
      channelUp: (channel) => {
        if (held === null) return
        if (channel.readyState === 'open') giveHeld()
        else channel.addEventListener('open', giveHeld, { once: true })
      },
    }
  })

  const first = useRef(choice)
  // Ahead of the player's own effects: one that gives up at once must be the second thing said.
  useLayoutEffect(() => {
    const { kind, why } = first.current
    if (latest.current.media !== null) latest.current.onTransport(kind, why, { detail: null, opening: null })
  }, [])

  return { kind: choice.kind, link: choice.link, still: choice.still, controls }
}
