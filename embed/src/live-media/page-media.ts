/**
 * page-media: what the player page keeps for the media connection from one camera to the next (planning#1368): the one
 * connection to the hub, and what the device's decoder has answered. Nothing is made before a camera asks for it, so a
 * page that was not offered the media connection has none, and neither has one that waits for its first camera.
 */
import {
  DecoderAnswers,
  dialWebSocket,
  findMediaSource,
  HubLink,
  mediaSocketUrl,
  type SystemLimit,
} from '@dominevo/ui-library/media-player'
import type { TicketRequest } from '../../../src/live/page-ticket'
import { createTicketClient } from './ticket-client'

export interface PageMedia {
  /** What keeps every camera from the media connection, as far as it is known now. */
  readonly limit: (hubUrl: string) => SystemLimit | null
  /** The connection to the hub at this address. The same one as long as the address is the same. */
  readonly linkTo: (hubUrl: string) => HubLink
  readonly answers: DecoderAnswers
  readonly ticketAnswer: (raw: unknown) => void
  /** A player left the page. A small window it had goes with it, and the document is not told. */
  readonly pictureGone: () => void
  readonly close: () => void
}

/** A page from a file, or over https, may open a socket to an https hub only. At home on plain http it is WebRTC. */
export function canReach(hubUrl: string): boolean {
  return /^https:/i.test(hubUrl)
}

const OUTSIDE_EVENTS = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged'] as const

function isWatchedOutside(): boolean {
  // An element that left the page is still named for a moment.
  if (document.pictureInPictureElement?.isConnected === true) return true
  return Array.from(document.querySelectorAll('video')).some(
    (video) => video.webkitPresentationMode === 'picture-in-picture',
  )
}

export function createPageMedia(post: (request: TicketRequest) => void): PageMedia {
  const tickets = createTicketClient(post)
  const choice = findMediaSource()
  const answers = new DecoderAnswers((mime) => choice?.canPlay(mime) === true)
  let link: HubLink | null = null
  const onVisibility = (): void => {
    if (document.hidden) link?.hidden(isWatchedOutside())
    else link?.visible()
  }
  /** The small window opens and closes over a page that stays hidden: nothing else tells. */
  const onOutside = (): void => {
    if (document.hidden) onVisibility()
  }
  const linkTo = (hubUrl: string): HubLink => {
    if (link === null) {
      document.addEventListener('visibilitychange', onVisibility)
      // Capturing: an event of the element need not bubble.
      for (const event of OUTSIDE_EVENTS) document.addEventListener(event, onOutside, true)
      link = new HubLink(
        {
          mintTicket: tickets.ask,
          dialerOf: (address, ticket) => {
            const url = canReach(address) ? mediaSocketUrl({ hubUrl: address, ticket }) : null
            return url === null ? null : (events) => dialWebSocket(url, events)
          },
        },
        hubUrl,
      )
    } else link.moveTo(hubUrl)
    return link
  }
  return {
    answers,
    ticketAnswer: tickets.answer,
    pictureGone: onOutside,
    linkTo,
    limit: (hubUrl) => {
      if (choice === null) return 'no-media-source'
      return canReach(hubUrl) ? linkTo(hubUrl).limit : 'insecure-address'
    },
    close: () => {
      document.removeEventListener('visibilitychange', onVisibility)
      for (const event of OUTSIDE_EVENTS) document.removeEventListener(event, onOutside, true)
      link?.close()
      link = null
    },
  }
}
