/**
 * use-wall-media: what the tiles of a wall share of the hub's media connection (planning#1368). `null` when the host did
 * not offer it: then nothing of it exists on this page.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { TICKET_REQUEST_MESSAGE } from '../../../src/live/page-ticket'
import { emitHost, onEmbeddingHostCommand } from '../embed/host-bridge'
import { createOwnTickets, type OwnTickets } from './own-tickets'
import { createPageMedia, type PageMedia } from './page-media'
import { type Seat, WallSeats } from './wall-seats'

export interface WallMedia {
  readonly media: PageMedia
  readonly seats: WallSeats
  readonly hostOpensChannels: boolean
  /** Why there is no picture, in the viewer's language, by the word of the player. */
  readonly words: Readonly<Record<string, string>>
  /** Of a page that no host answers. `null`: the host does, and renews the login. */
  readonly own: OwnTickets | null
}

export interface WallMediaOffer {
  readonly hubUrl: string
  readonly isOffered: boolean
  readonly hostOpensChannels: boolean
  readonly words: Readonly<Record<string, string>> | undefined
  /** What the hub said last that it can do. */
  readonly hubFeatures: readonly string[] | undefined
  /** The login of a page without a host, with which it gets its tickets itself. */
  readonly ownLogin?: string | undefined
  /** The host renewed the login (planning#1368): a wall stays up for longer than one lasts. */
  readonly onToken: (token: string) => void
}

/** It opens no data channel: that takes a host. */
function mediaOfItsOwn(own: OwnTickets): PageMedia {
  const media: PageMedia = createPageMedia((question) => {
    if (question.type === TICKET_REQUEST_MESSAGE) void own.answer(question, media.ticketAnswer)
  })
  return media
}

export function createWallMedia(offer: Omit<WallMediaOffer, 'onToken'>): WallMedia | null {
  const { hubUrl, isOffered, hostOpensChannels, words, hubFeatures, ownLogin } = offer
  if (!isOffered) return null
  const own = ownLogin === undefined ? null : createOwnTickets({ hubUrl, login: ownLogin })
  const media = own === null ? createPageMedia(emitHost, emitHost) : mediaOfItsOwn(own)
  media.hub.remember(hubUrl, hubFeatures)
  const linkAt = (at: number) => media.linkTo(hubUrl, hostOpensChannels, at)
  return {
    media,
    seats: new WallSeats({ linkAt, letGo: media.letGo }),
    hostOpensChannels,
    words: words ?? {},
    own,
  }
}

/** Made once: a wall keeps what its configuration said. */
export function useWallMedia(offer: WallMediaOffer): WallMedia | null {
  const [wall] = useState(() => createWallMedia(offer))
  const { onToken } = offer
  const isOver = useIsViewOver(wall)
  // After the tiles have let go of their pictures.
  useEffect(() => {
    if (isOver) wall?.media.close()
  }, [isOver, wall])
  useEffect(() => {
    if (wall === null) return undefined
    const { media, seats } = wall
    const setToken = (raw: unknown): void => {
      if (typeof raw === 'string' && raw !== '') onToken(raw)
    }
    // Of the page object a wall has no more than this: the commands that move a camera are the single page's.
    const { ticketAnswer, channelAnswer } = media
    Object.assign(window, { __dominevoEmbedPage: { ticketAnswer, channelAnswer, setToken } })
    const off = onEmbeddingHostCommand((command) => {
      if (command.kind === 'ticketAnswer') media.ticketAnswer(command.value)
      else if (command.kind === 'channelAnswer') media.channelAnswer(command.value)
      else if (command.kind === 'setToken') setToken(command.value)
    })
    return () => {
      delete window.__dominevoEmbedPage
      off()
      seats.close()
      media.close()
    }
  }, [wall, onToken])
  return wall
}

const NEVER = { subscribe: () => () => undefined, isOver: () => false } as const

/** The login of this page has ended, and nobody renews it: no picture comes here any more. */
export function useIsViewOver(wall: WallMedia | null): boolean {
  const { subscribe, isOver } = wall?.own ?? NEVER
  return useSyncExternalStore(subscribe, isOver)
}

/** The connection of this tile, for as long as it wants one. */
export function useWallSeat(seats: WallSeats, deviceId: number, isWanted: boolean): Seat {
  const seat = useSyncExternalStore(seats.subscribe, () => seats.seatOf(deviceId))
  useEffect(() => {
    if (!isWanted) return undefined
    seats.take(deviceId)
    return () => seats.leave(deviceId)
  }, [seats, deviceId, isWanted])
  return seat
}
