/** planning#1794 — what is asked while the page's player is being made is kept for it. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMediaClip, type MediaClip, type MediaClipHears } from '../media-clip'
import { createMediaTimeline, type MediaTimeline } from '../media-timeline'
import { MediaTalks, TALK_VIEW_WAIT_MS } from '../media-talks'

afterEach(() => void vi.useRealTimers())

type HeldSession = NonNullable<Parameters<MediaTimeline['hold']>[0]>

const commands = () => {
  const done: unknown[][] = []
  const told =
    (name: string) =>
    (...args: unknown[]): void =>
      void done.push([name, ...args.filter((arg) => arg !== undefined)])
  const session: HeldSession = {
    timeline: {
      seek: told('seek'),
      scrubStart: told('scrubStart'),
      scrubTo: told('scrubTo'),
      scrubCommit: told('scrubCommit'),
      pause: told('pause'),
      resume: told('resume'),
      setRate: told('setRate'),
      step: told('step'),
      goLive: told('goLive'),
      warm: told('warm'),
    },
  }
  return { done, session }
}

function view(momentMs: number | null = null, isComing = true) {
  const said: string[] = []
  const hears = {
    state: (word: string) => void said.push(word),
    shows: () => undefined,
    position: () => undefined,
    scrubDrawn: () => undefined,
    stepRefused: () => void said.push('step-refused'),
    note: () => undefined,
    notDone: (what: string) => void said.push(`not done: ${what}`),
  }
  const timeline = createMediaTimeline({ startMs: null, hears, coming: () => (isComing ? { momentMs } : null) })
  return { said, timeline }
}

describe('a timeline whose player is being made', () => {
  it('keeps a position, its speed and its pause, and the player begins there', () => {
    const { said, timeline } = view()
    timeline.seek(1_000)
    expect(timeline.start()).toEqual({ kind: 'recorded', atMs: 1_000 })
    timeline.setRate(2)
    timeline.setRate(0)
    const { done, session } = commands()
    timeline.hold(session)
    expect(done).toEqual([['setRate', 2], ['pause']])
    expect(said).toEqual([])
  })

  it('seeks the player to where it was moved on after it was told where to begin', () => {
    const { timeline } = view()
    timeline.seek(1_000)
    timeline.start()
    timeline.seek(2_000)
    const { done, session } = commands()
    timeline.hold(session)
    expect(done).toEqual([['seek', 2_000], ['setRate', 1]])
  })

  it('stays live through the start of a drag, and hands the drag over with its moment', () => {
    const { timeline } = view()
    timeline.scrubStart('d1')
    expect(timeline.place()).toBeNull()
    timeline.scrubTo(3_000, { mode: 'fine', velocity: 2 })
    expect(timeline.start()).toEqual({ kind: 'recorded', atMs: 3_000 })
    const { done, session } = commands()
    timeline.hold(session)
    expect(done).toEqual([['scrubStart', 'd1'], ['scrubTo', 3_000, { mode: 'fine', velocity: 2 }], ['setRate', 1]])
  })

  it('steps from the moment of the picture once the player has its own', () => {
    const { timeline } = view(9_000)
    timeline.step(-1, 's1')
    expect(timeline.start()).toEqual({ kind: 'recorded', atMs: 9_000 })
    const { done, session } = commands()
    timeline.hold(session)
    expect(done).toEqual([['setRate', 1], ['pause']])
    timeline.news({ kind: 'position', atMs: 9_000 })
    expect(done.at(-1)).toEqual(['step', -1, 's1'])
  })

  it('refuses a step from a picture whose moment is not known', () => {
    const { said, timeline } = view(null)
    timeline.step(1)
    expect(said).toEqual(['step-refused'])
    expect(timeline.place()).toBeNull()
  })

  it('tells the host it is live when the player goes after going live', () => {
    const { said, timeline } = view()
    timeline.seek(1_000)
    const { session } = commands()
    timeline.hold(session)
    timeline.news({ kind: 'state', state: 'playing' })
    timeline.goLive()
    timeline.hold(null)
    expect(said).toEqual(['playing', 'live'])
  })

  it('fails as it always did where no player is coming', () => {
    const { said, timeline } = view(null, false)
    timeline.seek(1_000)
    expect(said).toEqual(['not done: seek', 'error'])
  })
})

type HeldClip = NonNullable<Parameters<MediaClip['hold']>[0]>

describe('a clip asked while the player is being made', () => {
  const hears = () => {
    const said: string[] = []
    const told =
      (name: string) =>
      (arg?: unknown): void =>
        void said.push(`${name}:${String(arg)}`)
    const heard: MediaClipHears = {
      state: told('state'),
      position: told('position'),
      info: told('info'),
      rate: told('rate'),
      scrubDrawn: told('scrubDrawn'),
      stepRefused: told('stepRefused'),
      opening: told('opening'),
      opened: told('opened'),
      heldUp: told('heldUp'),
      over: told('over'),
      notDone: told('notDone'),
    }
    return { said, heard }
  }
  const asked = { clipId: 'c1', provider: 'p', offsetMs: 0 }

  it('is what that player starts with, at the chosen speed and pause', () => {
    const { said, heard } = hears()
    const clip = createMediaClip({ startsWith: null, hears: heard, comes: () => true })
    clip.play(asked, 'press')
    expect(clip.start()).toEqual({ kind: 'clip', ...asked })
    expect(clip.mayOpen()).toBe(true)
    clip.setRate(2)
    clip.setRate(0)
    const done: unknown[][] = []
    const told =
      (name: string) =>
      (...args: unknown[]): void =>
        void done.push([name, ...args])
    const commands: HeldClip['clip'] = {
      open: told('open'),
      seek: told('seek'),
      scrubStart: told('scrubStart'),
      scrubTo: told('scrubTo'),
      scrubCommit: told('scrubCommit'),
      pause: told('pause'),
      resume: told('resume'),
      setRate: told('setRate'),
      step: told('step'),
    }
    clip.hold({ clip: commands, hasAskedForClip: false })
    expect(done).toEqual([['setRate', 2], ['pause']])
    expect(said).toEqual([])
  })

  it('fails as it always did where no player is coming', () => {
    const { said, heard } = hears()
    createMediaClip({ startsWith: null, hears: heard }).play(asked, 'press')
    expect(said).toContain('state:error')
  })
})

describe('a talk pressed while the view is being made', () => {
  const talks = (isComing: boolean) => new MediaTalks(() => undefined, () => isComing)
  const call = (made: MediaTalks) => {
    const started: string[] = []
    const commands = { start: () => { started.push('start'); made.news(7, { state: 'talking', obstacle: null }) }, stop: () => void started.push('stop') }
    return { started, commands }
  }

  it('says that it is connecting, and starts when the view has its picture', () => {
    const made = talks(true)
    made.press(7)
    expect(made.state()).toMatchObject({ activeId: 7, micState: 'starting' })
    const { started, commands } = call(made)
    made.hold(7, null)
    made.hold(7, commands)
    expect(started).toEqual([])
    made.arrived(7)
    expect(started).toEqual(['start'])
    expect(made.state().micState).toBe('talking')
    made.arrived(7)
    expect(started).toEqual(['start'])
  })

  it('is given up when no view comes, and starts nothing after it is let go', () => {
    vi.useFakeTimers()
    const made = talks(true)
    made.press(7)
    vi.advanceTimersByTime(TALK_VIEW_WAIT_MS)
    expect(made.state()).toMatchObject({ activeId: null, micState: 'error', trouble: { word: 'talk-live' } })
    made.press(7)
    made.release()
    const { started, commands } = call(made)
    made.hold(7, commands)
    made.arrived(7)
    expect(started).toEqual([])
  })

  it('fails at once where no view is coming, as it always did', () => {
    const made = talks(false)
    made.press(7)
    expect(made.state()).toMatchObject({ activeId: null, micState: 'error' })
  })
})
