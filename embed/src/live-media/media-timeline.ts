/**
 * media-timeline: the timeline of one camera over the hub's media connection (planning#1368). The host's commands come
 * in as it has always sent them, and what it hears back has the words of the WebRTC player, so nothing in the host
 * knows which of the two is there.
 *
 * Where the two differ:
 * - The host's speed 0 is a pause, and a pause holds over a new position. The player's `seek` plays.
 * - The player stands (`paused`) after a gap or a refusal, and in a drag. The host is told the gap or the failure, and
 *   takes `paused` for a person's pause: it does not hear that one.
 */
import type { LiveSession, ScrubHint, TimelineNews, TimelineState, ViewStart } from '@dominevo/ui-library/media-player'
import { type RecordedNote, recordedNoteOf } from '../../../src/live/live-notes'
import type { TimelineGestureWatch } from '../playback/timeline-gesture-watch'

/** The words of `recState`. */
export type RecordedWord = TimelineState | 'gap' | 'error'

export interface MediaTimelineHears {
  /** For the host. */
  readonly state: (word: RecordedWord) => void
  /** For what is drawn over the picture: also what the host is not told, which it would take for something else. */
  readonly shows: (word: RecordedWord) => void
  /** The moment of the picture on the screen. */
  readonly position: (atMs: number) => void
  readonly scrubDrawn: () => void
  readonly stepRefused: () => void
  /** Why no recording is shown. `null`: nothing to say any more. */
  readonly note: (note: RecordedNote | null) => void
  /** Something asked for was not done. */
  readonly notDone: (what: string, reason: string, data?: Readonly<Record<string, unknown>>) => void
}

export interface MediaTimelineInput {
  /** `null`: the view opens live. */
  readonly startMs: number | null
  readonly hears: MediaTimelineHears
  /** What measures a gesture of the host, where one does. */
  readonly gestures?: Pick<TimelineGestureWatch, 'wire' | 'state' | 'position' | 'failed'>
}

/** Where a recording stands, for a player that takes over from this one. */
export interface RecordingPlace {
  readonly atMs: number
  /** 0: it is paused. */
  readonly rate: number
}

export interface MediaTimeline {
  /** Where a player begins: where the page was opened, or where the last player of this view stood. */
  start(): ViewStart
  hold(session: Pick<LiveSession, 'timeline'> | null): void
  news(news: TimelineNews): void
  /** `null`: the view is live. */
  place(): RecordingPlace | null
  seek(atMs: number): void
  scrubStart(dragId?: string): void
  scrubTo(atMs: number, hint?: ScrubHint): void
  scrubCommit(atMs: number, dragId?: string): void
  /** 0 is a pause. */
  setRate(rate: number): void
  step(dir: 1 | -1, stepId?: string): void
  goLive(): void
  warm(atMs: number): void
}

/** Refused, these leave a person without the recording that was asked for. */
const ASKS_FOR_A_RECORDING: ReadonlySet<string> = new Set(['open', 'seek', 'scrubStart', 'scrubTo', 'scrubCommit', 'resume'])

export function createMediaTimeline({ startMs, hears, gestures }: MediaTimelineInput): MediaTimeline {
  const opensRecorded = startMs !== null
  let commands: LiveSession['timeline'] | null = null
  let view: TimelineState = opensRecorded ? 'loading' : 'live'
  let isRecorded = opensRecorded
  let atMs = startMs ?? 0
  let isPaused = false
  let rate = 1
  /** What the host was told last instead of the pause that follows. */
  let standsAfter: 'gap' | 'error' | null = null
  /** The host was told of a recording, or opened on one, since the view was live last. */
  let isHostElsewhere = opensRecorded
  let drag: { isRefused: boolean } | null = null
  /** A position was asked for, and the gesture has not seen its picture. */
  let isLanding = opensRecorded

  const tell = (word: RecordedWord): void => {
    isHostElsewhere = word !== 'live'
    hears.shows(word)
    hears.state(word)
  }

  const fails = (note: RecordedNote | null): void => {
    standsAfter = 'error'
    isPaused = false
    isLanding = false
    if (view === 'live') isRecorded = false
    gestures?.state('error')
    if (note !== null) hears.note(note)
    tell('error')
    if (view === 'live') hears.shows('live')
  }

  /** @returns the player's commands; without a player the host is told. */
  const player = (what: string): LiveSession['timeline'] | null => {
    if (commands === null) {
      hears.notDone(what, 'no player')
      gestures?.failed()
      tell('error')
    }
    return commands
  }

  const goesTo = (what: 'seek' | 'scrubCommit', to: number, go: (timeline: LiveSession['timeline']) => void): void => {
    const timeline = player(what)
    if (timeline === null) return
    gestures?.wire(what)
    // The player is asked here, and answers with its picture: no other answer is owed.
    gestures?.state('loading')
    drag = null
    standsAfter = null
    isRecorded = true
    isLanding = true
    atMs = to
    go(timeline)
    if (!isRecorded) return
    timeline.setRate(rate)
    if (isPaused) timeline.pause()
  }

  const refused = (command: string, reason: string): void => {
    hears.notDone(command, reason)
    if (command === 'step') return hears.stepRefused()
    if (!ASKS_FOR_A_RECORDING.has(command)) return
    if (drag !== null) drag.isRefused = true
    // A view that could not be opened says why in the place of the picture.
    fails(command === 'open' ? null : recordedNoteOf(reason))
  }

  const isAt = (moment: number): void => {
    atMs = moment
    hears.note(null)
    if (drag !== null) gestures?.position(null, true)
    else if (isLanding) {
      isLanding = false
      gestures?.state(isPaused ? 'paused' : 'playing')
      gestures?.position(null, false)
    }
    hears.position(moment)
  }

  const isIn = (state: TimelineState): void => {
    view = state
    if (state === 'live') {
      isRecorded = false
      // A view that opens live is live to the host already.
      if (standsAfter === null && isHostElsewhere) tell('live')
      else hears.shows('live')
      return
    }
    if (state === 'paused' && (standsAfter !== null || drag !== null)) return hears.shows('paused')
    standsAfter = null
    tell(state)
  }

  return {
    start: () => (isRecorded ? { kind: 'recorded', atMs } : { kind: 'live' }),
    hold: (session) => {
      commands = session?.timeline ?? null
      if (commands === null || !isRecorded) return
      // It begins at the moment, and knows neither the speed nor the pause.
      commands.setRate(rate)
      if (isPaused) commands.pause()
    },
    news: (news) => {
      switch (news.kind) {
        case 'state':
          return isIn(news.state)
        case 'position':
          return isAt(news.atMs)
        case 'gap':
          hears.notDone('recording', 'gap', { atMs: news.atMs, nextAtMs: news.nextAtMs })
          standsAfter = 'gap'
          if (drag === null) {
            isLanding = false
            gestures?.state('gap')
          }
          return tell('gap')
        case 'scrub-drawn':
          return hears.scrubDrawn()
        case 'step':
          return news.isDrawn ? undefined : hears.stepRefused()
        case 'refused':
          return refused(news.command, news.reason)
      }
    },
    place: () => (isRecorded ? { atMs, rate: isPaused ? 0 : rate } : null),

    seek: (to) => goesTo('seek', to, (timeline) => timeline.seek(to)),
    scrubStart: (dragId) => {
      const timeline = player('scrubStart')
      // The host repeats it within one drag.
      if (timeline === null || drag !== null) return
      gestures?.wire('scrubStart')
      drag = { isRefused: false }
      standsAfter = null
      isRecorded = true
      timeline.scrubStart(dragId)
    },
    scrubTo: (to, hint) => {
      // Outside a drag it is a stray sample, and a drag that was refused is over but for its end.
      if (drag === null || drag.isRefused) return
      gestures?.wire('scrubTo')
      atMs = to
      commands?.scrubTo(to, hint)
    },
    scrubCommit: (to, dragId) => goesTo('scrubCommit', to, (timeline) => timeline.scrubCommit(to, dragId)),
    setRate: (next) => {
      const wasPaused = isPaused
      isPaused = next === 0
      if (next !== 0) rate = next
      // Live has no speed: it counts from the next recording on.
      if (!isRecorded) return
      if (isPaused) return commands?.pause()
      // The speed first: a recording that stands is not sent for again for it.
      commands?.setRate(rate)
      if (wasPaused) commands?.resume()
    },
    step: (dir, stepId) => {
      const timeline = player('stepFrame')
      if (timeline === null) return hears.stepRefused()
      gestures?.wire('stepFrame')
      if (isRecorded) isPaused = true
      timeline.step(dir, stepId)
    },
    goLive: () => {
      gestures?.wire('goLive')
      hears.note(null)
      standsAfter = null
      drag = null
      isLanding = false
      isRecorded = false
      isPaused = false
      rate = 1
      commands?.goLive()
      // The player says it with its first live picture, and nothing where it shows one already.
      if (view === 'live') tell('live')
    },
    warm: (to) => commands?.warm(to),
  }
}
