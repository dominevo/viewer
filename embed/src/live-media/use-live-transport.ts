/**
 * use-live-transport: which player draws a camera (planning#1368): the hub's media connection (`MediaPicture`), or the
 * WebRTC player. The person chose it on the device, the host passes that on, and nothing here changes it: neither a
 * failure nor something this browser, this address or this hub cannot do. The first is tried again by the media player
 * itself. For the second there is no picture, and the view says why (`end`), until a person asks again.
 *
 * With WebRTC chosen nothing here has any effect.
 */
import type { HandOverReason, HubLink, LiveSession, SystemLimit } from '@dominevo/ui-library/media-player'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PageMedia } from './page-media'

/** Why the media connection can bring no picture here. `old-hub`: it does not know what it was asked. */
export type ViewEnd = SystemLimit | 'old-hub'

export interface LiveTransportInput {
  /** `null`: WebRTC is chosen. */
  readonly media: PageMedia | null
  readonly hubUrl: string
  /** The host opens data channels for the page (`src/live/page-channel.ts`). */
  readonly hostOpensChannels: boolean
  /** Another number: the picture is asked for again. */
  readonly reconnectSignal: number
  /** Said once for each opening that ends so. */
  readonly onEnd: (why: ViewEnd, detail: string | null) => void
}

interface Opening {
  /** `null`: WebRTC, or the view has ended. */
  readonly link: HubLink | null
  readonly end: ViewEnd | null
  readonly detail: string | null
  readonly signal: number
}

export interface LiveTransport extends Pick<Opening, 'link' | 'end'> {
  readonly controls: LiveTransportControls
}

/** Stable for the life of the player: for callbacks that are made once. */
export interface LiveTransportControls {
  /** The same for the life of the player. */
  readonly isMedia: () => boolean
  readonly holdSession: (session: LiveSession | null) => void
  /** To be called in the touch that asks for it, which a browser may want. No effect on WebRTC. */
  readonly setMuted: (isMuted: boolean) => void
  /** The media player gave up for good. */
  readonly left: (reason: HandOverReason, detail: string | null) => void
}

function openingOf({ media, hubUrl, hostOpensChannels, reconnectSignal: signal }: LiveTransportInput): Opening {
  const end = media?.limit(hubUrl, hostOpensChannels) ?? null
  const link = media === null || end !== null ? null : media.linkTo(hubUrl, hostOpensChannels)
  return { link, end, detail: null, signal }
}

export function useLiveTransport(input: LiveTransportInput): LiveTransport {
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [opening, setOpening] = useState(() => openingOf(input))
  const [controls] = useState((): LiveTransportControls => {
    const isMedia = input.media !== null
    let session: LiveSession | null = null
    return {
      isMedia: () => isMedia,
      holdSession: (next) => {
        session = next
      },
      setMuted: (isMuted) => session?.setMuted(isMuted),
      left: (reason, detail) => {
        const end = reason === 'no-media-source' || reason === 'insecure-address' ? reason : 'old-hub'
        setOpening({ link: null, end, detail, signal: latest.current.reconnectSignal })
      },
    }
  })

  useLayoutEffect(() => {
    if (opening.end !== null) latest.current.onEnd(opening.end, opening.detail)
  }, [opening])

  const { reconnectSignal } = input
  useEffect(() => {
    if (opening.end !== null && opening.signal !== reconnectSignal) setOpening(openingOf(latest.current))
  }, [opening, reconnectSignal])

  return { link: opening.link, end: opening.end, controls }
}
