/**
 * ready-view — the one player page that stays loaded between two cameras, and who has it (planning#1368).
 *
 * Loading the player page is a good part of the wait for a camera. Here one page is loaded ahead (`page-camera.ts`:
 * it can wait without a camera), and the camera page borrows it: `take`, then `giveBack`. Behind the "keep the live
 * view ready" switch, off by default; without the switch there is no host and `take` always answers `null`.
 *
 * ## Who draws it
 *
 * `ReadyViewHost` owns the web view and never moves it to another parent, because that reloads the page. It lives in
 * the tabs screen, over the tabs' content, and the camera page is pushed over that screen as a transparent one. So the
 * view is BEHIND the camera page and shows through its picture box, and everything the page, a sheet or another screen
 * draws over the picture stays over it with no order to keep. A view in front of the navigator would cover the discs
 * and the gesture layer of the picture.
 *
 * ## An opening never waits for it
 *
 * `take` answers at once: the page, or `null` when it is not there, still loading, or busy. After a `take` the page has
 * `READY_VIEW_ANSWER_MS`, plus one turn of the app's thread for an answer that is already there and waits behind the
 * timer; silent past that, it is dead: the borrower is told (`onLost`) and opens a page of its own, and
 * this one is replaced. The same when the system ends the page.
 *
 * ## Whose words are these
 *
 * Each command carries a number, and everything before the answer to the NEWEST one is dropped (`hear`).
 *
 * ## Picture in picture
 *
 * The window belongs to the page. While it is open the page stays with its camera also after the camera page has gone.
 * It is then a hidden page that plays, with nobody to stop it, so it ends in one of these ways:
 *
 *  - the page says the window is gone (`PIP_WINDOW_SCRIPT`), whichever video element it was in;
 *  - the page is asked every `READY_VIEW_WINDOW_CHECK_MS`, and two questions in a row without an answer end the page
 *    (not in the background, where it may be suspended: the count starts again on return);
 *  - another player opens, on this page or on one of its own, or something else in the app starts to sound. A new
 *    camera has always closed the window of the one before, and two must never be heard together.
 *
 * ## How long it lives
 *
 * Never made at app start: the first camera page that used a page of its own, and left, is what asks for it. It is
 * built `READY_VIEW_BUILD_DELAY_MS` later and only while no camera page is on a page of its own, so that it does not
 * slow an opening down. The page keeps a hub connection and the access token, so it is unloaded, not just parked: after
 * `READY_VIEW_BACKGROUND_MS` in the background, on a memory warning, and with its host, which goes with the session
 * (logout, server removed, another hub or person) and with the switch. In the hands of a camera page, or in picture in
 * picture, it stays as that player always did, and goes when it is given back.
 */
import type { EmbedConfig } from '../embed-player-config.js'
import { log } from '../../lib/logger.js'
import { PAGE_CAP_WAITING, pageCameraScript, parsePageCameraReport, type TakeCamera } from '../../lib/page-camera.js'
import { endedWhileAway, PIP_MODE_ACTIVE } from '../../lib/pip-foreground.js'
import { parsePipModeReport, parsePipWindowReport, PIP_WINDOW_SCRIPT } from '../../lib/pip-request.js'
import type { ReadyViewPlacement } from './ready-view-placement.js'

export const READY_VIEW_SCOPE = 'live:ready'

/** The page answers a command in the same turn it gets it; the rest is two bridge hops on a busy app thread. */
export const READY_VIEW_ANSWER_MS = 500
/** How long a new page may take to say that it waits, the hub's copy included. */
export const READY_VIEW_LOAD_MS = 15_000
/** From the last camera page that used its own page to building this one. */
export const READY_VIEW_BUILD_DELAY_MS = 1_000
/** How often a page whose window outlived its camera page is asked whether the window is still there. */
export const READY_VIEW_WINDOW_CHECK_MS = 5_000
/** How long an unused page is kept in the background. */
export const READY_VIEW_BACKGROUND_MS = 20_000

/** Why the page was taken away from who had it, or replaced. */
export type ReadyViewLoss =
  /** No answer in time. */
  | 'silent'
  /** The system ended the page's process. */
  | 'ended'
  /** The page started over by itself, and is on no camera. */
  | 'restarted'
  /** The page could not take the camera. */
  | 'refused'
  /** The borrower wants a new page. */
  | 'abandoned'
  /** Its floating window ended while the app was away (planning#1777). */
  | 'window ended away'
  /** The host went: logout, another server, the switch. */
  | 'closed'

export interface ReadyViewSurface {
  readonly injectJavaScript: (script: string) => void
}

export interface ReadyViewHolder {
  /** The page is on the camera last asked for; what it says from here is about that one. */
  readonly onAnswered: () => void
  readonly onMessage: (raw: string) => void
  /** The page is gone for this holder. It opens its own. */
  readonly onLost: (why: ReadyViewLoss) => void
}

export type ReadyViewTake = Omit<TakeCamera, 'request'>

export interface ReadyViewLease {
  readonly injectJavaScript: (script: string) => void
  /** Another camera on the same page; the old one's picture in picture closes. `false`: not yours any more. */
  readonly change: (take: ReadyViewTake) => boolean
  readonly place: (placement: ReadyViewPlacement) => void
  /** Let the picture be seen. Hidden again by `giveBack`. */
  readonly show: () => void
  readonly setMuted: (muted: boolean) => void
  /** The page does not serve any more: replace it. The holder is told through `onLost`. */
  readonly abandon: () => void
  readonly giveBack: () => void
}

/** What the host draws. */
export interface ReadyViewSnapshot {
  readonly mounted: boolean
  /** One page: another number is another document. */
  readonly generation: number
  readonly shown: boolean
  readonly placement: ReadyViewPlacement | null
  /** A picture in picture window outlived its camera page, and it has sound. */
  readonly windowSound: boolean
}

type Use =
  | { readonly kind: 'held'; readonly holder: ReadyViewHolder; deviceId: number; muted: boolean }
  | { readonly kind: 'window'; readonly deviceId: number }

const NOTHING: ReadyViewSnapshot = {
  mounted: false,
  generation: 0,
  shown: false,
  placement: null,
  windowSound: false,
}

type Timer = ReturnType<typeof setTimeout>

export class ReadyView {
  private snapshot: ReadyViewSnapshot = NOTHING
  private readonly listeners = new Set<() => void>()

  private hosted = false
  private surface: ReadyViewSurface | null = null
  private waiting = false
  private use: Use | null = null

  private count = 0
  private newest: string | null = null
  private answered = false
  private windowOpen = false

  /** Somebody used a camera since the page was last let go for good. */
  private wanted = false
  private leaveWhenFree = false
  private ownPages = 0
  /** Every player on a page of its own, wherever it is: beside one, no window is kept. */
  private others = 0
  private unanswered = 0
  private backgroundAtMs: number | null = null
  /** When a window nobody holds ended with the app away. */
  private windowEndedAwayAtMs: number | null = null

  private answerTimer: Timer | null = null
  private windowTimer: Timer | null = null
  private loadTimer: Timer | null = null
  private buildTimer: Timer | null = null
  private backgroundTimer: Timer | null = null

  // ── What the host sees ────────────────────────────────────────────────────

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): ReadyViewSnapshot => this.snapshot

  /** The camera the page has, or `null`. */
  readonly camera = (): number | null => this.use?.deviceId ?? null

  /** The host is there; the returned call takes everything down with it. */
  open(): () => void {
    this.hosted = true
    return () => {
      const { use } = this
      this.hosted = false
      this.wanted = false
      this.leaveWhenFree = false
      this.backgroundAtMs = null
      this.backgroundTimer = stop(this.backgroundTimer)
      this.buildTimer = stop(this.buildTimer)
      this.unload()
      if (use?.kind === 'held') use.holder.onLost('closed')
    }
  }

  setSurface(surface: ReadyViewSurface | null): void {
    this.surface = surface
  }

  /** A message of the page. */
  hear(raw: string): void {
    const report = parsePageCameraReport(raw)
    if (report !== null) {
      if (report.request === null) return this.pageStarted(report.caps.includes(PAGE_CAP_WAITING))
      if (report.request !== this.newest || this.answered) return
      this.answered = true
      this.answerTimer = stop(this.answerTimer)
      const { use } = this
      if (use?.kind !== 'held') return
      if (report.refused === undefined) return use.holder.onAnswered()
      log.warn(READY_VIEW_SCOPE, 'the page refused the camera', { tags: { deviceId: use.deviceId }, reason: report.refused })
      this.use = null
      this.publish({ shown: false })
      use.holder.onLost('refused')
      return this.freed()
    }
    const inWindow = parsePipWindowReport(raw)
    if (!this.answered || this.use === null) return
    if (inWindow !== null) {
      // Asked of a page nobody holds; said late, it is not for the next holder either.
      if (this.use.kind !== 'window') return
      this.unanswered = 0
      if (!inWindow.open) this.windowClosed()
      return
    }
    const mode = raw.includes('"pipmode"') ? parsePipModeReport(raw) : null
    if (mode !== null) this.windowOpen = mode.mode === PIP_MODE_ACTIVE
    if (this.use.kind === 'held') return this.use.holder.onMessage(raw)
    if (mode !== null && !this.windowOpen) this.windowClosed(mode.at)
  }

  /** The system ended the page's process: nothing more will come from it. */
  pageEnded(): void {
    this.replace('ended')
  }

  /** A renewed access token. A camera page tells the page itself, so this is for one without. */
  renewToken(script: string): void {
    if (this.waiting && this.use?.kind !== 'held') this.surface?.injectJavaScript(script)
  }

  background(): void {
    if (this.backgroundAtMs !== null) return
    this.backgroundAtMs = Date.now()
    this.buildTimer = stop(this.buildTimer)
    this.backgroundTimer = setTimeout(() => {
      if (this.use === null) this.unload()
    }, READY_VIEW_BACKGROUND_MS)
  }

  /** The timer above does not run in a suspended app, so the time away is read again here. */
  foreground(): void {
    if (this.backgroundAtMs === null) return
    if (this.use === null && this.awayTooLong()) this.unload()
    this.backgroundAtMs = null
    this.backgroundTimer = stop(this.backgroundTimer)
    const endedAway = endedWhileAway(this.windowEndedAwayAtMs, Date.now())
    this.windowEndedAwayAtMs = null
    // A camera page that has the page by now replaces it itself.
    if (endedAway && this.snapshot.mounted && this.use?.kind !== 'held') return this.replace('window ended away')
    if (this.use?.kind === 'window') this.watchWindow()
    this.schedule()
  }

  /** Not built again before another camera has been used. */
  memoryWarning(): void {
    if (this.use !== null) {
      this.leaveWhenFree = true
      return
    }
    this.letGo()
  }

  // ── What a camera page does ───────────────────────────────────────────────

  /** Can be taken now. A window that outlived its camera page does not hold it: it closes for the next camera. */
  isFree(): boolean {
    return this.waiting && this.use?.kind !== 'held' && this.surface !== null
  }

  /** Close the window that outlived its camera page, if there is one. */
  endWindow(why: 'closed' | 'another player' | 'other sound'): void {
    if (this.use?.kind !== 'window') return
    log.info(READY_VIEW_SCOPE, 'picture in picture is over', { tags: { deviceId: this.use.deviceId }, why })
    this.release()
  }

  take(take: ReadyViewTake, holder: ReadyViewHolder): ReadyViewLease | null {
    if (!this.isFree()) return null
    const mine: Use = { kind: 'held', holder, deviceId: take.config.deviceId, muted: take.config.muted }
    this.windowTimer = stop(this.windowTimer)
    this.use = mine
    this.publish({ windowSound: false })
    this.ask((request) => pageCameraScript({ kind: 'takeCamera', value: { request, ...take } }))
    const ifMine = (run: () => void): void => {
      if (this.use === mine) run()
    }
    return {
      injectJavaScript: (script) => ifMine(() => this.surface?.injectJavaScript(script)),
      change: (next) => {
        if (this.use !== mine) return false
        mine.deviceId = next.config.deviceId
        mine.muted = next.config.muted
        this.publish({})
        this.ask((request) => pageCameraScript({ kind: 'takeCamera', value: { request, ...next } }))
        return true
      },
      place: (placement) => ifMine(() => this.publish({ placement })),
      show: () => ifMine(() => this.publish({ shown: true })),
      setMuted: (muted) => {
        mine.muted = muted
      },
      abandon: () => ifMine(() => this.replace('abandoned')),
      giveBack: () => ifMine(() => this.giveBack(mine.deviceId, mine.muted)),
    }
  }

  /** A player that is never offered this page opens; call the answer when it leaves. */
  otherPlayer(): () => void {
    this.others += 1
    this.endWindow('another player')
    let open = true
    return () => {
      if (open) this.others -= 1
      open = false
    }
  }

  /** A camera page opens a page of its own; call the answer when it leaves. */
  ownPage(): () => void {
    const leave = this.otherPlayer()
    this.ownPages += 1
    this.buildTimer = stop(this.buildTimer)
    let open = true
    return () => {
      if (!open) return
      open = false
      leave()
      this.ownPages -= 1
      this.wanted = true
      this.schedule()
    }
  }

  // ── Inside ────────────────────────────────────────────────────────────────

  /**
   * The window nobody holds closed, `at` the time the page saw it where it says one. Closed with the app away, the page
   * could not clean up after it; that word may be heard only once the app is in front again.
   */
  private windowClosed(at: number = Date.now()): void {
    if (this.backgroundAtMs !== null) this.windowEndedAwayAtMs = at
    else if (endedWhileAway(at, Date.now())) return this.replace('window ended away')
    this.endWindow('closed')
  }

  private giveBack(deviceId: number, muted: boolean): void {
    if (!this.windowOpen || this.others > 0) return this.release()
    log.info(READY_VIEW_SCOPE, 'the page stays with its camera: picture in picture is open', { tags: { deviceId } })
    this.use = { kind: 'window', deviceId }
    this.publish({ shown: false, windowSound: !muted })
    this.watchWindow()
  }

  private watchWindow(): void {
    this.windowTimer = stop(this.windowTimer)
    this.unanswered = 0
    this.checkWindow()
  }

  private checkWindow(): void {
    // One question without an answer may be the app coming back from a pause; two are a page that is gone.
    // In the background the page may be suspended with its window open, so there no answer says nothing.
    if (this.backgroundAtMs === null) {
      if (this.unanswered >= 2) return this.replace('silent')
      this.unanswered += 1
    }
    this.surface?.injectJavaScript(PIP_WINDOW_SCRIPT)
    this.windowTimer = setTimeout(() => this.checkWindow(), READY_VIEW_WINDOW_CHECK_MS)
  }

  private release(): void {
    this.windowTimer = stop(this.windowTimer)
    this.use = null
    this.publish({ shown: false, windowSound: false })
    this.ask((request) => pageCameraScript({ kind: 'giveBackCamera', value: { request } }))
    this.freed()
  }

  private freed(): void {
    if (this.leaveWhenFree) this.letGo()
    else if (this.awayTooLong()) this.unload()
  }

  private letGo(): void {
    this.leaveWhenFree = false
    this.wanted = false
    this.buildTimer = stop(this.buildTimer)
    this.unload()
  }

  private awayTooLong(): boolean {
    return this.backgroundAtMs !== null && Date.now() - this.backgroundAtMs >= READY_VIEW_BACKGROUND_MS
  }

  private ask(script: (request: string) => string): void {
    this.count += 1
    this.newest = `${this.snapshot.generation}-${this.count}`
    this.answered = false
    this.windowOpen = false
    stop(this.answerTimer)
    this.answerTimer = setTimeout(() => {
      this.answerTimer = setTimeout(() => this.replace('silent'), 0)
    }, READY_VIEW_ANSWER_MS)
    this.surface?.injectJavaScript(script(this.newest))
  }

  private pageStarted(canWait: boolean): void {
    if (this.waiting) {
      // It reloaded by itself. It waits again, but whoever had it lost the camera.
      const { use } = this
      this.use = null
      this.newest = null
      this.answerTimer = stop(this.answerTimer)
      this.windowTimer = stop(this.windowTimer)
      this.publish({ shown: false, windowSound: false })
      if (use?.kind === 'held') use.holder.onLost('restarted')
      return this.freed()
    }
    if (!canWait || !this.snapshot.mounted) return
    this.loadTimer = stop(this.loadTimer)
    this.waiting = true
    log.info(READY_VIEW_SCOPE, 'the live view is ready', { generation: this.snapshot.generation })
  }

  private replace(why: ReadyViewLoss): void {
    if (!this.snapshot.mounted) return
    const { use } = this
    log.warn(READY_VIEW_SCOPE, 'the ready live view is replaced', {
      ...(use === null ? {} : { tags: { deviceId: use.deviceId } }),
      why,
      held: use?.kind ?? 'free',
    })
    this.unload()
    if (use?.kind === 'held') use.holder.onLost(why)
    this.wanted = !this.leaveWhenFree
    this.leaveWhenFree = false
    this.schedule()
  }

  private unload(): void {
    this.answerTimer = stop(this.answerTimer)
    this.windowTimer = stop(this.windowTimer)
    this.loadTimer = stop(this.loadTimer)
    this.waiting = false
    this.use = null
    this.newest = null
    this.answered = false
    this.windowOpen = false
    if (this.snapshot.mounted) this.publish({ mounted: false, shown: false, placement: null, windowSound: false })
  }

  private schedule(): void {
    this.buildTimer = stop(this.buildTimer)
    if (!this.wanted || !this.hosted || this.snapshot.mounted || this.backgroundAtMs !== null || this.ownPages > 0) return
    this.buildTimer = setTimeout(() => {
      this.buildTimer = null
      this.publish({ mounted: true, generation: this.snapshot.generation + 1 })
      this.loadTimer = setTimeout(() => {
        log.warn(READY_VIEW_SCOPE, 'the page never said it waits: no ready live view until the next camera')
        this.letGo()
      }, READY_VIEW_LOAD_MS)
    }, READY_VIEW_BUILD_DELAY_MS)
  }

  private publish(change: Partial<ReadyViewSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change }
    this.listeners.forEach((listener) => listener())
  }
}

function stop(timer: Timer | null): null {
  if (timer !== null) clearTimeout(timer)
  return null
}

/** The app has one. */
export const readyView = new ReadyView()

/** What the page would have been loaded with, as a `take`. */
export function takeOf(config: EmbedConfig, box: { readonly w: number; readonly h: number } | null): ReadyViewTake {
  return box === null || box.w <= 0 || box.h <= 0 ? { config } : { config, box }
}
