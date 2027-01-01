/**
 * media-talks: the talk button over the hub's media connection (planning#1368), for one camera or a wall of them. One
 * talker at a time, as `use-exclusive-intercom.ts` has it for WebRTC. The player does the talking; this knows which
 * view it is, and keeps what a person is to read of a talk that is over.
 */
import type { TalkCommands, TalkNews } from '@dominevo/ui-library/media-player'
import type { TalkNote } from '../../../src/live/talk-notes'
import type { MicState } from '../embed/use-exclusive-intercom'
import { type TalkOver, talkTroubleOf } from './talk-trouble'

export interface TalkTrouble {
  readonly deviceId: number
  readonly word: TalkNote
}

export interface MediaTalkState {
  readonly activeId: number | null
  readonly micState: MicState
  /** Why the last press came to nothing. It passes. */
  readonly trouble: TalkTrouble | null
}

/** One log line. The words of the player and the hub go here, and nowhere else. */
export type TalkLog = (msg: string, deviceId: number, data: Readonly<Record<string, unknown>>) => void

export const TROUBLE_SHOWN_MS = 6_000
/** So long a press waits for the view that is being made for it. */
export const TALK_VIEW_WAIT_MS = 15_000

const SILENT: MediaTalkState = { activeId: null, micState: 'idle', trouble: null }

export class MediaTalks {
  private readonly views = new Map<number, TalkCommands>()
  private readonly listeners = new Set<() => void>()
  private now: MediaTalkState = SILENT
  private timer: ReturnType<typeof setTimeout> | undefined

  /** The camera whose view is being made for a press. */
  private awaited: number | null = null

  /** @param isComing whether a camera without a view is getting one for a press. */
  constructor(
    private readonly log: TalkLog,
    private readonly isComing: () => boolean = () => false,
  ) {}

  readonly state = (): MediaTalkState => this.now

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** @param view `null`: the view of this camera is gone. */
  hold(deviceId: number, view: TalkCommands | null): void {
    if (view !== null) {
      this.views.set(deviceId, view)
      return
    }
    this.views.delete(deviceId)
    // A press that waits for its view has lost none.
    if (this.now.activeId === deviceId && this.awaited !== deviceId) this.is(SILENT)
  }

  /** To be called in the touch itself: a browser gives its microphone only there. */
  press(deviceId: number): void {
    this.release()
    const view = this.views.get(deviceId)
    if (view === undefined) {
      if (!this.isComing()) return this.fails({ deviceId, word: 'talk-live' })
      this.is({ activeId: deviceId, micState: 'starting', trouble: null })
      this.awaited = deviceId
      this.timer = setTimeout(() => this.fails({ deviceId, word: 'talk-live' }), TALK_VIEW_WAIT_MS)
      return
    }
    this.starts(deviceId, view)
  }

  /** The view that was made for a press has its picture. */
  arrived(deviceId: number): void {
    const view = this.views.get(deviceId)
    if (this.awaited === deviceId && view !== undefined) this.starts(deviceId, view)
  }

  private starts(deviceId: number, view: TalkCommands): void {
    this.is({ activeId: deviceId, micState: 'starting', trouble: null })
    let hasAnswered = false
    const off = this.subscribe(() => {
      hasAnswered = true
    })
    view.start()
    off()
    // A view that is closing says nothing at all.
    if (!hasAnswered) this.fails({ deviceId, word: 'talk-live' })
  }

  release(): void {
    const { activeId } = this.now
    // First, so that its own farewell finds it over.
    if (this.now !== SILENT) this.is(SILENT)
    if (activeId !== null) this.views.get(activeId)?.stop()
  }

  news(deviceId: number, news: TalkNews): void {
    const isOver = news.state === 'ended' || news.state === 'refused'
    if (isOver) this.write(deviceId, news)
    if (this.now.activeId !== deviceId) return
    if (isOver) {
      const word = talkTroubleOf(news)
      if (word === null) this.is(SILENT)
      else this.fails({ deviceId, word })
    } else if (news.state !== 'idle') this.is({ activeId: deviceId, micState: news.state, trouble: null })
  }

  private fails(trouble: TalkTrouble): void {
    this.is({ activeId: null, micState: 'error', trouble })
    this.timer = setTimeout(() => this.is(SILENT), TROUBLE_SHOWN_MS)
  }

  private is(next: MediaTalkState): void {
    clearTimeout(this.timer)
    this.awaited = null
    this.now = next
    for (const listener of [...this.listeners]) listener()
  }

  private write(deviceId: number, news: TalkOver): void {
    const { startedAfterMs, sent, dropped, detail } = news.report
    const { reason } = news
    const numbers = { startedAfterMs, sent, dropped, detail }
    if (news.state === 'ended') this.log('talk ended', deviceId, { reason, ...numbers })
    else {
      const { obstacle, retryAfterS } = news
      this.log('talk refused', deviceId, { reason, obstacle, retryAfterS, ...numbers })
    }
  }
}
