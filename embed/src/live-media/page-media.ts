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
import type { ChannelRequest } from '../../../src/live/page-channel'
import type { TicketRequest } from '../../../src/live/page-ticket'
import { createChannelClient } from './channel-client'
import { type ChannelSetUp, type DialCarrier, dialDataChannel } from './dial-data-channel'
import { createTicketClient } from './ticket-client'

/** What the page asks of its host. */
export type PageQuestion = TicketRequest | ChannelRequest

export interface PageMedia {
  /** What keeps every camera from the media connection, as far as it is known now. */
  readonly limit: (hubUrl: string, hostOpensChannels: boolean) => SystemLimit | null
  /** The connection to the hub at this address. The same one as long as the address is the same. */
  readonly linkTo: (hubUrl: string, hostOpensChannels: boolean) => HubLink
  readonly answers: DecoderAnswers
  readonly ticketAnswer: (raw: unknown) => void
  readonly channelAnswer: (raw: unknown) => void
  /** How long the last data channel took to open. `null`: none was opened. */
  readonly channelSetUp: () => ChannelSetUp | null
  /** A player left the page. A small window it had goes with it, and the document is not told. */
  readonly pictureGone: () => void
  readonly close: () => void
}

/**
 * What carries the media connection to a hub at this address. A page from a file, or over https, may open a socket to an
 * https hub only. To an http one it is a data channel, for which the host makes the call. `null`: neither.
 */
export function carrierTo(hubUrl: string, hostOpensChannels: boolean): 'websocket' | 'datachannel' | null {
  if (/^https:/i.test(hubUrl)) return 'websocket'
  const isPossible = hostOpensChannels && typeof RTCPeerConnection !== 'undefined'
  return isPossible && /^http:/i.test(hubUrl) ? 'datachannel' : null
}

const OUTSIDE_EVENTS = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged'] as const

function isWatchedOutside(): boolean {
  // An element that left the page is still named for a moment.
  if (document.pictureInPictureElement?.isConnected === true) return true
  return Array.from(document.querySelectorAll('video')).some(
    (video) => video.webkitPresentationMode === 'picture-in-picture',
  )
}

export function createPageMedia(post: (request: PageQuestion) => void): PageMedia {
  const tickets = createTicketClient(post)
  const channels = createChannelClient(post)
  let setUp: ChannelSetUp | null = null
  /** What the host said with the last camera. It holds while the page waits for the next one. */
  let opensChannels = false
  const dialerOf = (hubUrl: string, ticket: string | null): DialCarrier | null => {
    const carrier = carrierTo(hubUrl, opensChannels)
    if (carrier === null) return null
    if (carrier === 'datachannel') {
      const ask = async (offer: string): Promise<string | null> =>
        ticket === null ? null : channels.ask(ticket, offer)
      const onOpen = (took: ChannelSetUp): void => {
        setUp = took
      }
      return (events) => dialDataChannel({ ask, onOpen }, events)
    }
    const url = mediaSocketUrl({ hubUrl, ticket })
    return url === null ? null : (events) => dialWebSocket(url, events)
  }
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
  const linkTo = (hubUrl: string, hostOpensChannels: boolean): HubLink => {
    opensChannels = hostOpensChannels
    if (link === null) {
      document.addEventListener('visibilitychange', onVisibility)
      // Capturing: an event of the element need not bubble.
      for (const event of OUTSIDE_EVENTS) document.addEventListener(event, onOutside, true)
      link = new HubLink({ mintTicket: tickets.ask, dialerOf }, hubUrl)
    } else link.moveTo(hubUrl)
    return link
  }
  return {
    answers,
    ticketAnswer: tickets.answer,
    channelAnswer: channels.answer,
    channelSetUp: () => setUp,
    pictureGone: onOutside,
    linkTo,
    limit: (hubUrl, hostOpensChannels) => {
      if (choice === null) return 'no-media-source'
      return carrierTo(hubUrl, hostOpensChannels) === null ? 'insecure-address' : null
    },
    close: () => {
      document.removeEventListener('visibilitychange', onVisibility)
      for (const event of OUTSIDE_EVENTS) document.removeEventListener(event, onOutside, true)
      link?.close()
      link = null
    },
  }
}
