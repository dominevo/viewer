/**
 * use-wall-media: what the tiles of a wall share of the hub's media connection (planning#1368). `null` when the host did
 * not offer it: then nothing of it exists on this page.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { emitHost, onEmbeddingHostCommand } from '../embed/host-bridge'
import { createPageMedia, type PageMedia } from './page-media'
import { type Seat, WallSeats } from './wall-seats'
import type { LiveTransportKind } from '../../../src/live/live-open-report'

export interface WallMedia {
  readonly media: PageMedia
  readonly seats: WallSeats
  readonly hostOpensChannels: boolean
  /** A tile says which player it is on. `null`: it is gone. */
  readonly onTransport: (deviceId: number, kind: LiveTransportKind | null) => void
  /** A tile that has no player, as a paused one, is on the media connection: that is what was chosen. */
  readonly isOnMedia: (deviceId: number) => boolean
  /** Why there is no picture, in the viewer's language, by the word of the player. */
  readonly words: Readonly<Record<string, string>>
}

export interface WallMediaOffer {
  readonly hubUrl: string
  readonly isOffered: boolean
  readonly hostOpensChannels: boolean
  readonly words: Readonly<Record<string, string>> | undefined
  /** What the hub said last that it can do. */
  readonly hubFeatures: readonly string[] | undefined
  /** The host renewed the login (planning#1368): a wall stays up for longer than one lasts. */
  readonly onToken: (token: string) => void
}

export function createWallMedia(offer: Omit<WallMediaOffer, 'onToken'>): WallMedia | null {
  const { hubUrl, isOffered, hostOpensChannels, words, hubFeatures } = offer
  if (!isOffered) return null
  const media = createPageMedia(emitHost, emitHost)
  media.hub.remember(hubUrl, hubFeatures)
  const linkAt = (at: number) => media.linkTo(hubUrl, hostOpensChannels, at)
  const onWebrtc = new Set<number>()
  return {
    media,
    seats: new WallSeats({ linkAt, letGo: media.letGo }),
    hostOpensChannels,
    onTransport: (deviceId, kind) => {
      if (kind === 'webrtc') onWebrtc.add(deviceId)
      else onWebrtc.delete(deviceId)
    },
    isOnMedia: (deviceId) => !onWebrtc.has(deviceId),
    words: words ?? {},
  }
}

/** Made once: a wall keeps what its configuration said. */
export function useWallMedia(offer: WallMediaOffer): WallMedia | null {
  const [wall] = useState(() => createWallMedia(offer))
  const { onToken } = offer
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
