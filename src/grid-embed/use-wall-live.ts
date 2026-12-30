/**
 * use-wall-live: what both hosts of a wall do for its tiles on the hub's media connection (planning#1368): the offer,
 * the two answers a page needs, and the measure of the openings. With WebRTC chosen, or a hub without that connection,
 * it does nothing: the page is told of nothing, and is not listened to.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { AppState } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { networkPathOf } from '../connection/route-channel.js'
import { log } from '../lib/logger.js'
import { answerChannelRequest } from '../live/answer-channel-request.js'
import { answerTicketRequest } from '../live/answer-ticket-request.js'
import { coerceHubWord } from '../lib/hub-word.js'
import { liveNoteTexts } from '../live/live-notes.js'
import { coerceLiveOpenReport } from '../live/live-open-report.js'
import { liveRefusalTexts } from '../live/live-refusal-text.js'
import { type ChannelAnswer, coerceChannelRequest } from '../live/page-channel.js'
import { coerceTicketRequest, type TicketAnswer } from '../live/page-ticket.js'
import { LIVE_OPEN_SCOPE } from '../live/use-live-open.js'
import { talkNoteTexts } from '../live/talk-notes.js'
import { useMediaOffer } from '../live/use-view-opening.js'
import type { GridQuality } from '../store/grid-store.js'
import { knownHubFeatures, useHubWordStore } from '../store/hub-word-store.js'
import type { WallMediaOffer } from './embed-config.js'
import { createWallOpenings, type WallOpenings } from './wall-openings.js'

/** A wall keeps its offer as one view does, whatever cameras come and go. */
const THE_WALL = -1

export interface WallLiveInput {
  readonly devices: readonly number[]
  readonly pausedIds: readonly number[]
  readonly quality: GridQuality
  readonly giveTicket: (answer: TicketAnswer) => void
  readonly giveChannel: (answer: ChannelAnswer) => void
  /** The login the page was loaded with, renewed. */
  readonly giveToken: (token: string) => void
}

export interface WallLive {
  /** For the page's configuration. */
  readonly media: WallMediaOffer | null
  /** @returns whether the message was for this. A native page's messages are JSON. */
  readonly heard: (message: unknown) => boolean
}

function parsed(message: unknown): unknown {
  if (typeof message !== 'string') return message
  try {
    return JSON.parse(message)
  } catch {
    return null
  }
}

export function useWallLive(input: WallLiveInput): WallLive {
  const { devices, pausedIds } = input
  const { t } = useTranslation()
  const { controller } = useConnection()
  const { offersMedia } = useMediaOffer(THE_WALL)
  const latest = useRef(input)
  useEffect(() => {
    latest.current = input
  })

  const openings = useRef<WallOpenings | null>(null)
  useEffect(() => {
    if (!offersMedia) return undefined
    const made = createWallOpenings({
      now: Date.now,
      context: () => {
        const { quality } = latest.current
        return { path: networkPathOf(controller.getRoute()), requested: quality, power: null }
      },
      write: (line) => log.info(LIVE_OPEN_SCOPE, 'live opening', line),
    })
    openings.current = made
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') made.end('backgrounded')
    })
    return () => {
      sub.remove()
      made.end('closed')
      openings.current = null
    }
  }, [offersMedia, controller])

  const playingKey = devices.filter((id) => !pausedIds.includes(id)).join(',')
  useEffect(() => {
    openings.current?.playing(playingKey === '' ? [] : playingKey.split(',').map(Number))
  }, [playingKey, offersMedia])

  // A wall stays up for longer than a login lasts, and its page asks the hub for a talk by itself.
  const { token } = useServer()
  const givenToken = useRef(token)
  useEffect(() => {
    if (!offersMedia || token === null || token === '' || token === givenToken.current) return
    givenToken.current = token
    latest.current.giveToken(token)
  }, [offersMedia, token])

  const media = useMemo(() => (offersMedia ? { words: { ...liveRefusalTexts(t), ...liveNoteTexts(t), ...talkNoteTexts(t) }, ...knownHubFeatures() } : null), [offersMedia, t])
  const heard = useCallback(
    (message: unknown): boolean => {
      if (!offersMedia) return false
      const data = parsed(message)
      const ticketAsked = coerceTicketRequest(data)
      if (ticketAsked !== null) {
        void answerTicketRequest(ticketAsked, controller.getSystem(), (answer) => latest.current.giveTicket(answer))
        return true
      }
      const channelAsked = coerceChannelRequest(data)
      if (channelAsked !== null) {
        void answerChannelRequest(channelAsked, controller.getSystem(), (answer) => latest.current.giveChannel(answer))
        return true
      }
      const word = coerceHubWord(data)
      if (word !== null) {
        useHubWordStore.getState().heard(word.features)
        return true
      }
      const report = coerceLiveOpenReport(data)
      if (report === null) return false
      openings.current?.reported(report)
      return true
    },
    [offersMedia, controller],
  )
  return { media, heard }
}
