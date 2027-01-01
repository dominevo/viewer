/**
 * host-picture-controller: one camera's live picture drawn by the host (planning#1794). It hears the host's words, says
 * who is to draw (`picture-handoff.ts`), and turns the words into the news the page already has from its own player.
 * Made once per player. No React.
 */
import {
  parseHostPictureWord,
  type PictureMessage,
  type PicturePresentedSaid,
  type PictureQuality,
  type PictureStateSaid,
  type PictureWant,
  pictureMomentAt,
} from '../../../src/live/host-picture'
import { handoff, handoffView, type HandoffEvent, type HandoffPhase } from './picture-handoff'
import type { PlayerStateReport } from './state-report'

/** How far the picture's moment is carried on past the last one the host named. It names one every 100 ms. */
export const MOMENT_AHEAD_MS = 200
/** No word of the picture for so long: nothing is drawn over it as if it moved. The host says one every 100 ms. */
export const STILL_AFTER_MS = 1_000

/** What the page is told of the host's picture, while that is the one there. */
export interface HostPictureHears {
  readonly state: (report: PlayerStateReport) => void
  readonly served: (served: string | null, reduced: string | null) => void
  readonly sound: (isOn: boolean, reason: string | null) => void
}

/** What the person has chosen, as the host is to know it. */
export interface HostPicturePerson {
  readonly muted: boolean
  readonly quality: PictureQuality
  /** A person asked for the picture. */
  readonly isAsked: boolean
}

export interface HostPictureSnapshot {
  readonly phase: HandoffPhase
  /** Width over height of the host's picture. `null`: it has not said. */
  readonly aspect: number | null
  /** Another picture came lately. */
  readonly isMoving: boolean
  /** A person asked the page's player for something since it was last without one. */
  readonly isPressed: boolean
}

export interface HostPictureInput {
  readonly deviceId: number
  /** The page opens on a recording or a clip. */
  readonly opensInPage: boolean
  readonly post: (message: PictureMessage) => void
  /** The phone's clock, which the host's words are stamped with. */
  readonly now: () => number
}

export interface HostPictureController {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => HostPictureSnapshot
  listen(hears: HostPictureHears): void
  /** A word of the host. Of another camera, or not understood: dropped. */
  say(raw: unknown): void
  person(person: HostPicturePerson): void
  /** The picture is asked for again. */
  again(): void
  /** A recording or a clip is what is to be shown. */
  recorded(is: boolean): void
  talking(is: boolean): void
  pageShows(): void
  pressed(): void
  /** The moment of the host's picture now. `null`: not known. */
  momentMs(): number | null
  dispose(): void
}

const NEVER_BY_ITSELF: ReadonlySet<string> = new Set(['source-lost', 'no-source'])

function reportOf(said: PictureStateSaid): PlayerStateReport {
  if (said.state === 'playing') return { state: 'playing' }
  if (said.state !== 'ended') {
    return { state: 'connecting', retry: 'page', ...(said.state === 'waking' ? { isWaking: true } : {}) }
  }
  const isLong = NEVER_BY_ITSELF.has(said.reason) ? {} : { isLong: true }
  return { state: 'error', message: said.reason, retry: 'never', ...isLong }
}

export function createHostPicture({ deviceId, opensInPage, post, now }: HostPictureInput): HostPictureController {
  const listeners = new Set<() => void>()
  let shot: HostPictureSnapshot = {
    phase: opensInPage ? 'page' : 'host',
    aspect: null,
    isMoving: false,
    isPressed: false,
  }
  let hears: HostPictureHears | null = null
  let person: HostPicturePerson | null = null
  let isRecorded = opensInPage
  let isTalking = false
  let state: PictureStateSaid | null = null
  let presented: PicturePresentedSaid | null = null
  let still: ReturnType<typeof setTimeout> | undefined
  let wantSaid: string | null = null
  let pageHasPicture = false
  let isShowsSaid = false
  /** Of the last want said. A word that answers an older one is of a picture already let go. */
  let seq = 0

  const becomes = (changed: Partial<HostPictureSnapshot>): void => {
    const next = { ...shot, ...changed }
    const { phase, aspect, isMoving, isPressed } = shot
    if (next.phase === phase && next.aspect === aspect && next.isMoving === isMoving && next.isPressed === isPressed) return
    shot = next
    for (const listener of [...listeners]) listener()
  }

  const stops = (): void => {
    clearTimeout(still)
    becomes({ isMoving: false })
  }

  const send = (isAnew = false): void => {
    if (person === null) return
    const view = handoffView(shot.phase)
    const want: Omit<PictureWant, 'seq'> = {
      type: 'picture.want',
      by: view.by,
      deviceId,
      intent: person.isAsked ? 'play' : 'glance',
      quality: person.quality,
      muted: !view.isHostHeard || person.muted,
    }
    const said = JSON.stringify(want)
    if (isAnew || said !== wantSaid) {
      wantSaid = said
      seq += 1
      post({ ...want, seq })
    }
    if (want.by === 'host') isShowsSaid = false
    // Also after the want did not change: the host holds its picture until it hears this.
    else if (shot.phase === 'page' && pageHasPicture && !isShowsSaid) {
      isShowsSaid = true
      post({ type: 'picture.pageShows', deviceId })
    }
  }

  const step = (event: HandoffEvent): void => {
    const from = shot.phase
    const phase = handoff(from, event)
    if (phase !== from) {
      // From here on the host's picture is another one than these words are of.
      if (phase === 'page') {
        state = null
        presented = null
        stops()
      }
      if (phase === 'host') pageHasPicture = false
      becomes({ phase, ...(phase === 'host' ? { isPressed: false } : {}) })
    }
    send()
    // Back before the page had a picture: the host's was there all along, and is said again.
    if (from === 'to-page' && phase === 'host' && state !== null) hears?.state(reportOf(state))
  }

  const needs = (): void => step({ kind: 'needs-page', needs: isRecorded || isTalking })

  const heardState = (said: PictureStateSaid): void => {
    // Said of a view that was let go, by us.
    if (said.state === 'ended' && said.reason === 'stopped') return
    state = said
    if (said.state !== 'playing') stops()
    if (said.state === 'playing' || said.state === 'ended') step({ kind: 'host-shows' })
    hears?.state(reportOf(said))
  }

  const heardPresented = (said: PicturePresentedSaid): void => {
    presented = said
    clearTimeout(still)
    still = setTimeout(stops, STILL_AFTER_MS)
    becomes({ isMoving: true })
  }

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: () => shot,
    listen: (next) => {
      hears = next
    },
    say: (raw) => {
      const said = parseHostPictureWord(raw)
      if (said === null || said.deviceId !== deviceId || said.of < seq || shot.phase === 'page') return
      switch (said.type) {
        case 'picture.state':
          return heardState(said)
        case 'picture.aspect':
          return becomes({ aspect: said.width / said.height })
        case 'picture.served':
          return hears?.served(said.served, said.reduced)
        case 'picture.sound':
          return hears?.sound(said.on, said.reason)
        case 'picture.presented':
          return heardPresented(said)
      }
    },
    person: (next) => {
      person = next
      send()
    },
    again: () => send(true),
    recorded: (is) => {
      isRecorded = is
      needs()
    },
    talking: (is) => {
      isTalking = is
      needs()
    },
    pageShows: () => {
      pageHasPicture = true
      step({ kind: 'page-shows' })
    },
    pressed: () => becomes({ isPressed: true }),
    momentMs: () =>
      presented === null || state?.state !== 'playing' ? null : pictureMomentAt(presented, now(), MOMENT_AHEAD_MS),
    dispose: () => {
      clearTimeout(still)
      listeners.clear()
    },
  }
}
