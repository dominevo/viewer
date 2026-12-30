/**
 * media-clip: a clip that a camera or another home hub keeps, over the hub's media connection (planning#1368). The
 * commands of the host come in, and the news of the player go out in the words the host has always had. Every position
 * is of the clip, from its first picture, and never a moment of the day.
 *
 * To open one may wake a camera that sleeps on its battery. So it is opened for a press, once, and by nothing else: the
 * host that makes sure of it, its loop, a page or a player made anew find the clip here, asked for already.
 */
import type {
  ClipAsked,
  ClipCommands,
  ClipInfo,
  ClipNews,
  ClipOver,
  LiveSession,
  ScrubHint,
  ViewStart,
} from '@dominevo/ui-library/media-player'
import type { RecordedWord } from './media-timeline'

/** Who asks for a clip. Only a press opens one that was asked for before. */
export type ClipAsker = 'press' | 'host-makes-sure' | 'loop'

/** What `recState` says of a clip. */
export type ClipWord = Extract<RecordedWord, 'loading' | 'playing' | 'paused' | 'ended' | 'error'>

export interface MediaClipHears {
  readonly state: (word: ClipWord) => void
  readonly position: (offsetMs: number) => void
  readonly info: (clipId: string, info: ClipInfo) => void
  readonly scrubDrawn: () => void
  readonly stepRefused: () => void
  /** From the press to its first picture, or to its end. */
  readonly opening: (isOpening: boolean) => void
  readonly opened: (offsetMs: number) => void
  readonly over: (over: ClipOver, wasDrawn: boolean) => void
  readonly notDone: (what: string, reason: string) => void
}

export interface MediaClipInput {
  /** The clip the page was opened on. */
  readonly startsWith: ClipAsked | null
  readonly hears: MediaClipHears
}

/** Where a clip stands, for a player that takes over from this one. */
export interface ClipPlace {
  readonly clip: ClipAsked
  readonly offsetMs: number
  /** 0: it is paused. */
  readonly rate: number
}

type ClipSession = Pick<LiveSession, 'clip' | 'hasAskedForClip'>

export interface MediaClip {
  /** A clip has the view, also one that is over: its last picture stands until the host goes on to something else. */
  isShown(): boolean
  /** `null`: the view does not start with a clip. */
  start(): ViewStart | null
  /** Whether a player made now may ask the hub for it. */
  mayOpen(): boolean
  hold(session: ClipSession | null): void
  news(news: ClipNews): void
  place(): ClipPlace | null
  play(asked: ClipAsked, asker: ClipAsker): void
  /** A person wants the picture back. */
  again(): void
  /** The host goes on to something else. @returns the speed to go on with. */
  leave(): number
  seek(offsetMs: number): void
  scrubStart(dragId?: string): void
  scrubTo(offsetMs: number, hint?: ScrubHint): void
  scrubCommit(offsetMs: number, dragId?: string): void
  /** 0 is a pause. Without a clip it is kept for the next one. */
  setRate(rate: number): void
  step(dir: 1 | -1, stepId?: string): void
}

/** One clip, from its press on. */
interface Shown {
  readonly asked: ClipAsked
  /** The player was told to open it. */
  isAsked: boolean
  isOver: boolean
  isDrawn: boolean
  isTold: boolean
  isPaused: boolean
  isAtEnd: boolean
  /** It cannot go back to its start without being opened again. */
  isOneWay: boolean
  /** Of the picture on the screen. */
  offsetMs: number
}

/** Refused, these leave the host's bar where the picture is not. */
const MOVES: ReadonlySet<string> = new Set(['seek', 'scrubStart', 'scrubTo', 'scrubCommit', 'resume'])

const isSame = (one: ClipAsked, other: ClipAsked): boolean =>
  one.clipId === other.clipId && one.provider === other.provider

const shownNow = (asked: ClipAsked, isAsked: boolean): Shown => ({
  asked,
  isAsked,
  isOver: false,
  isDrawn: false,
  isTold: false,
  isPaused: false,
  isAtEnd: false,
  isOneWay: false,
  offsetMs: asked.offsetMs ?? 0,
})

export function createMediaClip({ startsWith, hears }: MediaClipInput): MediaClip {
  let shown: Shown | null = startsWith === null ? null : shownNow(startsWith, false)
  let session: ClipSession | null = null
  let rate = 1
  let isDragging = false
  /** Play was pressed at the end: when the clip cannot go back, that press opens it again. */
  let isPlayAtEnd = false

  const open = (asked: ClipAsked): void => {
    shown = shownNow(asked, true)
    isDragging = false
    isPlayAtEnd = false
    if (session === null) {
      hears.notDone('open', 'no player')
      shown.isOver = true
      return hears.state('error')
    }
    session.clip.open(asked)
    if (rate !== 1) session.clip.setRate(rate)
  }

  /** The player's commands, while there is a clip that can take one. */
  const commands = (): ClipCommands | null => (shown === null || shown.isOver ? null : (session?.clip ?? null))

  const backToStart = (): void => {
    if (shown?.isOneWay === false) commands()?.seek(0)
  }

  const goesTo = (offsetMs: number, go: (clip: ClipCommands) => void): void => {
    isDragging = false
    const clip = commands()
    // The host has moved its bar already.
    if (clip === null) return hears.position(shown?.offsetMs ?? offsetMs)
    go(clip)
    // The player plays from there; the host's pause holds.
    if (shown?.isPaused === true) clip.pause()
  }

  const refused = (at: Shown, command: string, reason: string): void => {
    hears.notDone(command, reason)
    if (command === 'step') return hears.stepRefused()
    if (command === 'setRate') {
      rate = 1
      return
    }
    if (!MOVES.has(command)) return
    if (at.isAtEnd) at.isOneWay = true
    if (isPlayAtEnd) return open({ ...at.asked, offsetMs: 0 })
    hears.position(at.offsetMs)
  }

  const isIn = (at: Shown, state: Extract<ClipNews, { kind: 'state' }>['state']): void => {
    if (state === 'opening' && !at.isTold) {
      at.isTold = true
      hears.opened(at.offsetMs)
    }
    hears.opening(state === 'opening')
    if (state === 'playing') {
      at.isDrawn = true
      at.isAtEnd = false
      isPlayAtEnd = false
    }
    if (state === 'ended') at.isAtEnd = true
    // It stands under the finger, and the host would take that for a person's pause.
    if (state === 'paused' && isDragging) return
    hears.state(state === 'opening' ? 'loading' : state)
  }

  const isOver = (over: ClipOver): void => {
    // The one before the clip that is shown now, or before the way back.
    if (shown === null || over.reason === 'left') return hears.over(over, true)
    shown.isOver = true
    shown.isAsked = true
    shown.offsetMs = over.offsetMs
    isDragging = false
    isPlayAtEnd = false
    hears.opening(false)
    hears.over(over, shown.isDrawn)
    hears.state('error')
  }

  return {
    isShown: () => shown !== null,
    start: () => (shown === null ? null : { kind: 'clip', ...shown.asked }),
    mayOpen: () => shown === null || !shown.isAsked,
    hold: (next) => {
      // The player remembers what it asked for, but not beyond its own life.
      if (next === null && session?.hasAskedForClip === true && shown !== null) shown.isAsked = true
      session = next
    },
    news: (news) => {
      if (news.kind === 'over') return isOver(news)
      if (shown === null) return
      switch (news.kind) {
        case 'state':
          return isIn(shown, news.state)
        case 'info':
          return hears.info(shown.asked.clipId, news)
        case 'position':
          shown.isDrawn = true
          shown.offsetMs = news.offsetMs
          return hears.position(news.offsetMs)
        case 'scrub-drawn':
          return hears.scrubDrawn()
        case 'step':
          return news.isDrawn ? undefined : hears.stepRefused()
        case 'refused':
          return refused(shown, news.command, news.reason)
      }
    },
    place: () => {
      if (shown === null) return null
      return { clip: shown.asked, offsetMs: shown.offsetMs, rate: shown.isPaused ? 0 : rate }
    },
    play: (asked, asker) => {
      const isKnown = shown !== null && isSame(shown.asked, asked)
      if (asker === 'press') return open(asked)
      if (asker === 'host-makes-sure') return isKnown ? undefined : open(asked)
      if (isKnown && shown?.isAtEnd === true) backToStart()
    },
    again: () => {
      if (shown?.isOver === true) open({ ...shown.asked, offsetMs: shown.offsetMs })
    },
    leave: () => {
      const goesOnWith = shown?.isPaused === true ? 0 : rate
      if (shown !== null) hears.opening(false)
      shown = null
      isDragging = false
      isPlayAtEnd = false
      return goesOnWith
    },
    seek: (offsetMs) => goesTo(offsetMs, (clip) => clip.seek(offsetMs)),
    scrubStart: (dragId) => {
      const clip = commands()
      // The host repeats it within one drag.
      if (clip === null || isDragging) return
      isDragging = true
      clip.scrubStart(dragId)
    },
    scrubTo: (offsetMs, hint) => {
      if (isDragging) commands()?.scrubTo(offsetMs, hint)
    },
    scrubCommit: (offsetMs, dragId) => goesTo(offsetMs, (clip) => clip.scrubCommit(offsetMs, dragId)),
    setRate: (next) => {
      const isNew = next !== 0 && next !== rate
      if (next !== 0) rate = next
      if (shown === null) return
      const wasPaused = shown.isPaused
      shown.isPaused = next === 0
      const clip = commands()
      if (clip === null) return
      if (next === 0) return clip.pause()
      if (isNew) clip.setRate(rate)
      if (!wasPaused) return
      if (!shown.isAtEnd) return clip.resume()
      isPlayAtEnd = true
      if (shown.isOneWay) open({ ...shown.asked, offsetMs: 0 })
      else clip.seek(0)
    },
    step: (dir, stepId) => {
      const clip = commands()
      if (clip === null || shown === null) return hears.stepRefused()
      shown.isPaused = true
      clip.step(dir, stepId)
    },
  }
}
