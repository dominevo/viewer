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
  /** How fast it plays, which may be less than was asked. */
  readonly rate: (clipId: string, rate: number) => void
  readonly scrubDrawn: () => void
  readonly stepRefused: () => void
  /** From the press to its first picture, or to its end. */
  readonly opening: (isOpening: boolean) => void
  readonly opened: (offsetMs: number) => void
  /** Somebody else has the camera: a jump was not made, and the clip stands until play or another one. */
  readonly heldUp: (isHeldUp: boolean) => void
  readonly over: (over: ClipOver, wasDrawn: boolean) => void
  readonly notDone: (what: string, reason: string) => void
}

export interface MediaClipInput {
  /** The clip the page was opened on. */
  readonly startsWith: ClipAsked | null
  readonly hears: MediaClipHears
  /** A player is being made for this view: a clip asked for meanwhile is what it starts with. */
  readonly comes?: () => boolean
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
  /** Its pictures follow a finger. */
  isDragServed: boolean
  /** It stands, and nobody paused it: a jump found the camera busy. */
  isHeldUp: boolean
  /** The speed it has. */
  rate: number
  /** Of the picture on the screen. */
  offsetMs: number
}

/** Refused, these leave the host's bar where the picture is not. */
const MOVES: ReadonlySet<string> = new Set(['seek', 'scrubStart', 'scrubTo', 'scrubCommit', 'resume'])

/** Refused as busy, these leave the clip standing. */
const HOLDS_UP: ReadonlySet<string> = new Set(['seek', 'scrubCommit', 'resume', 'step'])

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
  isDragServed: true,
  isHeldUp: false,
  rate: 1,
  offsetMs: asked.offsetMs ?? 0,
})

export function createMediaClip({ startsWith, hears, comes }: MediaClipInput): MediaClip {
  let shown: Shown | null = startsWith === null ? null : shownNow(startsWith, false)
  let session: ClipSession | null = null
  /** What the person chose: this clip may be slower. */
  let rate = 1
  let isDragging = false
  /** Play was pressed at the end: when the clip cannot go back, that press opens it again. */
  let isPlayAtEnd = false
  /** The clip waits for a player that has not been made. */
  let isAwaiting = false

  const holdsUp = (at: Shown, is: boolean): void => {
    if (at.isHeldUp === is) return
    at.isHeldUp = is
    hears.heldUp(is)
  }

  const open = (asked: ClipAsked): void => {
    if (shown !== null) holdsUp(shown, false)
    if (session === null && comes?.() === true) {
      shown = shownNow(asked, false)
      isAwaiting = true
      isDragging = false
      isPlayAtEnd = false
      return
    }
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
    if (reason === 'busy' && HOLDS_UP.has(command)) {
      isPlayAtEnd = false
      if (command === 'step') hears.stepRefused()
      hears.position(at.offsetMs)
      return holdsUp(at, true)
    }
    if (command === 'step') return hears.stepRefused()
    if (command === 'setRate') {
      rate = at.rate
      return hears.rate(at.asked.clipId, rate)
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
    if (state !== 'paused') holdsUp(at, false)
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
      if (next === null || !isAwaiting) return
      isAwaiting = false
      // It starts with the clip, and knows neither the speed nor the pause.
      if (rate !== 1) next.clip.setRate(rate)
      if (shown?.isPaused === true) next.clip.pause()
    },
    news: (news) => {
      if (news.kind === 'over') return isOver(news)
      if (shown === null) return
      switch (news.kind) {
        case 'state':
          return isIn(shown, news.state)
        case 'info':
          // An older hub does not say it, and refuses.
          if (news.seekBack !== undefined) shown.isOneWay = !news.seekBack
          if (news.drag !== undefined) shown.isDragServed = news.drag
          return hears.info(shown.asked.clipId, news)
        case 'rate':
          shown.rate = news.rate
          return hears.rate(shown.asked.clipId, news.rate)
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
      if (shown !== null) {
        hears.opening(false)
        holdsUp(shown, false)
      }
      shown = null
      isAwaiting = false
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
      if (shown?.isDragServed === true) clip.scrubStart(dragId)
    },
    scrubTo: (offsetMs, hint) => {
      if (isDragging && shown?.isDragServed === true) commands()?.scrubTo(offsetMs, hint)
    },
    scrubCommit: (offsetMs, dragId) => goesTo(offsetMs, (clip) => clip.scrubCommit(offsetMs, dragId)),
    setRate: (next) => {
      const isNew = next !== 0 && next !== rate
      if (next !== 0) rate = next
      if (shown === null) return
      const wasPaused = shown.isPaused || shown.isHeldUp
      shown.isPaused = next === 0
      const clip = commands()
      if (clip === null) return
      if (next === 0) return clip.pause()
      if (isNew) clip.setRate(rate)
      if (!wasPaused) return
      // The jump that was not made is asked for again.
      if (shown.isHeldUp || !shown.isAtEnd) return clip.resume()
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
