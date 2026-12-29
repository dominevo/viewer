/**
 * page-media: what a page keeps for the media connection from one camera to the next (planning#1368): the connection to
 * the hub, and what the device's decoder has answered. Nothing is made before a camera asks for it, so a page that was
 * not offered the media connection has none, and neither has one that waits for its first camera.
 *
 * The page of one camera has one connection. A wall takes another one where the hub allows no more streams on the first
 * (`wall-seats.ts`): they are numbered from 0, and share everything else.
 */
import {
  DecoderAnswers,
  dialWebSocket,
  findMediaSource,
  HubLink,
  mediaSocketUrl,
  type SystemLimit,
} from '@dominevo/ui-library/media-player'
import { HUB_WORD_MESSAGE, type HubWordMessage } from '../../../src/lib/hub-word'
import type { ChannelRequest } from '../../../src/live/page-channel'
import type { TicketRequest } from '../../../src/live/page-ticket'
import { createChannelClient } from './channel-client'
import { type ChannelSetUp, type DialCarrier, dialDataChannel } from './dial-data-channel'
import { HubFeatures } from './hub-features'
import { createTicketClient } from './ticket-client'

/** What the page asks of its host. */
export type PageQuestion = TicketRequest | ChannelRequest

export interface PageMedia {
  /** What keeps every camera from the media connection, as far as it is known now. */
  readonly limit: (hubUrl: string, hostOpensChannels: boolean) => SystemLimit | null
  /** The connection to the hub at this address. The same one as long as the address is the same. */
  readonly linkTo: (hubUrl: string, hostOpensChannels: boolean, at?: number) => HubLink
  /** What the hub said that it can do. */
  readonly hub: Pick<HubFeatures, 'of' | 'remember' | 'subscribe'>
  /** Has the hub say again what it can do, once for a page. No view needs the connection made for it. */
  readonly askHub: (hubUrl: string, hostOpensChannels: boolean) => void
  /** Nothing is played on this connection any more. */
  readonly letGo: (at: number) => void
  readonly answers: DecoderAnswers
  readonly ticketAnswer: (raw: unknown) => void
  readonly channelAnswer: (raw: unknown) => void
  /** How long the last data channel of this connection took to open. `null`: none was opened. */
  readonly channelSetUp: (at?: number) => ChannelSetUp | null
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

export function createPageMedia(
  post: (request: PageQuestion) => void,
  passOn?: (word: HubWordMessage) => void,
): PageMedia {
  const tickets = createTicketClient(post)
  const channels = createChannelClient(post)
  const setUps = new Map<number, ChannelSetUp>()
  /** What the host said with the last camera. It holds while the page waits for the next one. */
  let opensChannels = false
  const dialerOf = (at: number, hubUrl: string, ticket: string | null): DialCarrier | null => {
    const carrier = carrierTo(hubUrl, opensChannels)
    if (carrier === null) return null
    if (carrier === 'datachannel') {
      const ask = async (offer: string): Promise<string | null> =>
        ticket === null ? null : channels.ask(ticket, offer)
      const onOpen = (took: ChannelSetUp): void => {
        setUps.set(at, took)
      }
      return (events) => dialDataChannel({ ask, onOpen }, events)
    }
    const url = mediaSocketUrl({ hubUrl, ticket })
    return url === null ? null : (events) => dialWebSocket(url, events)
  }
  const choice = findMediaSource()
  const answers = new DecoderAnswers((mime) => choice?.canPlay(mime) === true)
  const links = new Map<number, HubLink>()
  const hub = new HubFeatures()
  let isHubAsked = false
  /** Made to ask the hub, and wanted by no view so far. */
  let onlyAsks: HubLink | null = null
  const onVisibility = (): void => {
    if (document.hidden) {
      const keep = isWatchedOutside()
      for (const link of links.values()) link.hidden(keep)
    } else for (const link of links.values()) link.visible()
  }
  /** The small window opens and closes over a page that stays hidden: nothing else tells. */
  const onOutside = (): void => {
    if (document.hidden) onVisibility()
  }
  const listen = (): void => {
    document.addEventListener('visibilitychange', onVisibility)
    // Capturing: an event of the element need not bubble.
    for (const event of OUTSIDE_EVENTS) document.addEventListener(event, onOutside, true)
  }
  const stopListening = (): void => {
    document.removeEventListener('visibilitychange', onVisibility)
    for (const event of OUTSIDE_EVENTS) document.removeEventListener(event, onOutside, true)
  }
  const linkTo = (hubUrl: string, hostOpensChannels: boolean, at = 0): HubLink => {
    opensChannels = hostOpensChannels
    onlyAsks = null
    const known = links.get(at)
    if (known !== undefined) {
      known.moveTo(hubUrl)
      return known
    }
    if (links.size === 0) listen()
    const link = new HubLink(
      {
        mintTicket: tickets.ask,
        dialerOf: (url, ticket) => dialerOf(at, url, ticket),
        onHubWord: (word) => {
          hub.heard(word)
          passOn?.({ type: HUB_WORD_MESSAGE, features: word.features })
        },
      },
      hubUrl,
    )
    links.set(at, link)
    return link
  }
  const letGo = (at: number): void => {
    links.get(at)?.close()
    links.delete(at)
    setUps.delete(at)
    if (links.size === 0) stopListening()
  }
  const askHub = (hubUrl: string, hostOpensChannels: boolean): void => {
    if (isHubAsked || links.size > 0) return
    isHubAsked = true
    const link = linkTo(hubUrl, hostOpensChannels)
    onlyAsks = link
    void link.acquire().then(() => {
      if (onlyAsks === link) letGo(0)
    })
  }
  return {
    answers,
    hub,
    askHub,
    ticketAnswer: tickets.answer,
    channelAnswer: channels.answer,
    channelSetUp: (at = 0) => setUps.get(at) ?? null,
    pictureGone: onOutside,
    linkTo,
    letGo,
    limit: (hubUrl, hostOpensChannels) => {
      if (choice === null) return 'no-media-source'
      return carrierTo(hubUrl, hostOpensChannels) === null ? 'insecure-address' : null
    },
    close: () => {
      for (const at of [...links.keys()]) letGo(at)
    },
  }
}
