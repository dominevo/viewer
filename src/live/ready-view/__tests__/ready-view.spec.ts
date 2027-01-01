/**
 * planning#1368 — the page that stays loaded between two cameras: who has it, whose words are passed on, and when it
 * is there at all.
 */
import { PIP_ENDED_AWAY_MS } from '../../../lib/pip-foreground.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../../lib/logger.js'
import { PIP_WINDOW_SCRIPT } from '../../../lib/pip-request.js'
import type { EmbedConfig } from '../../embed-player-config.js'
import { buildPlayerEmbedConfig } from '../../embed-player-config.js'
import {
  READY_VIEW_ANSWER_MS,
  READY_VIEW_BACKGROUND_MS,
  READY_VIEW_BUILD_DELAY_MS,
  READY_VIEW_LOAD_MS,
  READY_VIEW_WINDOW_CHECK_MS,
  ReadyView,
  type ReadyViewLoss,
} from '../ready-view.js'

const config = (deviceId: number, muted = true): EmbedConfig =>
  buildPlayerEmbedConfig({ serverUrl: 'http://hub.test', token: 'tok', deviceId, muted, stats: false, target: { kind: 'adaptive' } })

/** A page that does what it is told only when the spec says so. */
class FakePage {
  scripts: string[] = []
  readonly injectJavaScript = (script: string): void => {
    this.scripts = [...this.scripts, script]
  }
  requests(): readonly { kind: string; request: string; deviceId: number | null }[] {
    return this.scripts.flatMap((script) => {
      const found = /__dominevoEmbedPage\.(takeCamera|giveBackCamera)\((.*)\); true;$/.exec(script)
      if (found === null) return []
      const value = JSON.parse(found[2] ?? '')
      return [{ kind: found[1] ?? '', request: value.request, deviceId: value.config?.deviceId ?? null }]
    })
  }
  last(): string {
    return this.requests().at(-1)?.request ?? ''
  }
}

class Holder {
  heard: string[] = []
  lost: ReadyViewLoss[] = []
  answered = 0
  readonly onAnswered = (): void => void (this.answered += 1)
  readonly onMessage = (raw: string): void => void (this.heard = [...this.heard, raw])
  readonly onLost = (why: ReadyViewLoss): void => void (this.lost = [...this.lost, why])
}

const waits = JSON.stringify({ type: 'pageCamera', request: null, deviceId: null, caps: ['waiting'] })
const answer = (request: string, more: object = {}): string =>
  JSON.stringify({ type: 'pageCamera', request, deviceId: 1, caps: ['waiting'], ...more })
const pip = (mode: string): string => JSON.stringify({ type: 'pipmode', mode })

let view: ReadyView
let page: FakePage
let close: () => void

/** What the host does when it draws the page. */
function load(): void {
  page = new FakePage()
  view.setSurface(page)
}
function used(): void {
  view.ownPage()()
}
function ready(): void {
  used()
  vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
  load()
  view.hear(waits)
}
function taken(deviceId = 1): { holder: Holder; lease: NonNullable<ReturnType<ReadyView['take']>> } {
  const holder = new Holder()
  const lease = view.take({ config: config(deviceId, false) }, holder)
  if (lease === null) throw new Error('not free')
  return { holder, lease }
}
const mounted = (): boolean => view.getSnapshot().mounted

beforeEach(() => {
  vi.useFakeTimers()
  view = new ReadyView()
  close = view.open()
})
afterEach(() => {
  close()
  vi.useRealTimers()
})

describe('whose words are passed on', () => {
  it('nothing before the answer to the newest request', () => {
    ready()
    const { holder, lease } = taken(1)
    view.hear('{"type":"state","state":"playing"}')
    expect(holder.heard).toEqual([])
    const first = page.last()
    expect(lease.change({ config: config(2) })).toBe(true)
    view.hear(answer(first))
    view.hear('late, of camera 1')
    expect([holder.answered, holder.heard]).toEqual([0, []])
    view.hear(answer(page.last()))
    view.hear('of camera 2')
    expect([holder.answered, holder.heard]).toEqual([1, ['of camera 2']])
    expect(page.requests().map((r) => r.deviceId)).toEqual([1, 2])
  })

  it('two pages in quick succession end on the second one', () => {
    ready()
    const a = taken(1)
    const first = page.last()
    a.lease.giveBack()
    const b = taken(2)
    view.hear(answer(first))
    view.hear('of camera 1')
    view.hear(answer(page.last()))
    view.hear('of camera 2')
    expect([a.holder.answered, a.holder.heard]).toEqual([0, []])
    expect([b.holder.answered, b.holder.heard]).toEqual([1, ['of camera 2']])
    expect(page.requests().map((r) => r.kind)).toEqual(['takeCamera', 'giveBackCamera', 'takeCamera'])
  })

  it('a lease given back commands nothing any more', () => {
    ready()
    const a = taken(1)
    a.lease.giveBack()
    const b = taken(2)
    const before = page.scripts.length
    a.lease.injectJavaScript('mute')
    a.lease.show()
    a.lease.abandon()
    a.lease.giveBack()
    expect(a.lease.change({ config: config(3) })).toBe(false)
    expect(page.scripts.length).toBe(before)
    expect([view.getSnapshot().shown, b.holder.lost]).toEqual([false, []])
  })
})

describe('an opening never waits', () => {
  it('there is no page before the first camera, while it loads, and while it is busy', () => {
    expect(view.take({ config: config(1) }, new Holder())).toBeNull()
    used()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    load()
    expect(view.isFree()).toBe(false)
    expect(view.take({ config: config(1) }, new Holder())).toBeNull()
    view.hear(waits)
    taken(1)
    expect(view.take({ config: config(2) }, new Holder())).toBeNull()
  })

  it('a silent page is dropped after the bound, its borrower told once, and another one is built', () => {
    ready()
    const { holder } = taken()
    vi.advanceTimersByTime(READY_VIEW_ANSWER_MS - 1)
    expect(holder.lost).toEqual([])
    vi.advanceTimersByTime(2)
    expect([holder.lost, mounted()]).toEqual([['silent'], false])
    const old = view.getSnapshot().generation
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect([mounted(), view.getSnapshot().generation]).toEqual([true, old + 1])
  })

  it('an answered page is not silent', () => {
    ready()
    const { holder } = taken()
    view.hear(answer(page.last()))
    vi.advanceTimersByTime(60_000)
    expect([holder.lost, mounted()]).toEqual([[], true])
  })

  it('also a page that does not take the give-back is replaced', () => {
    ready()
    const { lease } = taken()
    view.hear(answer(page.last()))
    lease.giveBack()
    vi.advanceTimersByTime(READY_VIEW_ANSWER_MS + 1)
    expect(mounted()).toBe(false)
  })

  it('the system ends the page', () => {
    ready()
    const { holder } = taken()
    view.hear(answer(page.last()))
    view.pageEnded()
    expect([holder.lost, mounted()]).toEqual([['ended'], false])
  })

  it('the page reloads by itself: its camera is gone, the page is not', () => {
    ready()
    const { holder } = taken()
    view.hear(answer(page.last()))
    view.hear(waits)
    expect([holder.lost, mounted(), view.isFree()]).toEqual([['restarted'], true, true])
  })

  it('the page refuses the camera', () => {
    ready()
    const { holder } = taken()
    view.hear(answer(page.last(), { deviceId: null, refused: 'no token' }))
    expect([holder.lost, holder.answered, view.isFree()]).toEqual([['refused'], 0, true])
  })
})

describe('when it is there', () => {
  it('not at app start; after a camera, and not while another opens its own page', () => {
    vi.advanceTimersByTime(60_000)
    expect(mounted()).toBe(false)
    used()
    const leave = view.ownPage()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS * 2)
    expect(mounted()).toBe(false)
    leave()
    leave()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS - 1)
    expect(mounted()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(mounted()).toBe(true)
  })

  it('of two pages on their own, the one still open keeps it from being built', () => {
    const first = view.ownPage()
    const second = view.ownPage()
    first()
    // Sooner than the time a page has to load, after which it would be gone again.
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS * 2)
    expect(mounted()).toBe(false)
    second()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(mounted()).toBe(true)
  })

  it('a page that never says it waits is dropped, and not tried again before another camera', () => {
    used()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    load()
    view.hear(JSON.stringify({ type: 'pageCamera', request: null, deviceId: null, caps: [] }))
    vi.advanceTimersByTime(READY_VIEW_LOAD_MS)
    expect(mounted()).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(mounted()).toBe(false)
    used()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(mounted()).toBe(true)
  })

  it('unloaded after 20 s in the background and built again on return', () => {
    ready()
    view.background()
    vi.advanceTimersByTime(READY_VIEW_BACKGROUND_MS - 1)
    expect(mounted()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(mounted()).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(mounted()).toBe(false)
    view.foreground()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(mounted()).toBe(true)
  })

  it('a suspended app runs no timer: the time away counts on return', () => {
    ready()
    view.background()
    vi.setSystemTime(Date.now() + READY_VIEW_BACKGROUND_MS)
    view.foreground()
    expect(mounted()).toBe(false)
  })

  it('a short time away changes nothing', () => {
    ready()
    view.background()
    vi.advanceTimersByTime(5_000)
    view.foreground()
    vi.advanceTimersByTime(60_000)
    expect([mounted(), view.isFree()]).toEqual([true, true])
  })

  it('in use in the background it stays, and goes when it is given back', () => {
    ready()
    const { holder, lease } = taken()
    view.hear(answer(page.last()))
    view.background()
    vi.advanceTimersByTime(READY_VIEW_BACKGROUND_MS)
    expect([mounted(), holder.lost]).toEqual([true, []])
    lease.giveBack()
    expect(mounted()).toBe(false)
  })

  it('a memory warning drops it until another camera has been used', () => {
    ready()
    view.memoryWarning()
    expect(mounted()).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(mounted()).toBe(false)
    used()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(mounted()).toBe(true)
  })

  it('a memory warning while in use waits for the give-back', () => {
    ready()
    const { lease } = taken()
    view.hear(answer(page.last()))
    view.memoryWarning()
    expect(mounted()).toBe(true)
    lease.giveBack()
    expect(mounted()).toBe(false)
  })

  it('goes with its host, in use or not, and does not come back by itself', () => {
    ready()
    const { holder } = taken()
    view.hear(answer(page.last()))
    close()
    expect([mounted(), holder.lost]).toEqual([false, ['closed']])
    vi.advanceTimersByTime(60_000)
    close = view.open()
    vi.advanceTimersByTime(60_000)
    expect(mounted()).toBe(false)
  })
})

describe('picture in picture', () => {
  const inWindow = (open: boolean): string => JSON.stringify({ type: 'pipwindow', open })
  const checks = (): number => page.scripts.filter((script) => script === PIP_WINDOW_SCRIPT).length
  const kinds = (): string[] => page.requests().map((r) => r.kind)
  /** Camera 1's window is open and its camera page has gone. */
  function windowLeft(): Holder {
    ready()
    const { holder, lease } = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    lease.show()
    lease.giveBack()
    return holder
  }

  it('stays with its camera, and gives back when the window closes', () => {
    const holder = windowLeft()
    expect(kinds()).toEqual(['takeCamera'])
    expect(view.getSnapshot()).toMatchObject({ mounted: true, shown: false, windowSound: true })
    const heard = holder.heard.length
    view.hear('still of camera 1')
    expect(holder.heard.length).toBe(heard)
    view.hear(pip('inline'))
    expect(kinds()).toEqual(['takeCamera', 'giveBackCamera'])
    expect([view.getSnapshot().windowSound, view.isFree()]).toEqual([false, true])
  })

  it('ends also when only the document knows: the element with the listener was replaced', () => {
    windowLeft()
    expect(checks()).toBe(1)
    view.hear(inWindow(true))
    expect(kinds()).toEqual(['takeCamera'])
    view.hear(inWindow(false))
    expect([kinds(), view.getSnapshot().windowSound]).toEqual([['takeCamera', 'giveBackCamera'], false])
    view.hear(answer(page.last()))
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS * 5)
    expect([checks(), mounted()]).toEqual([1, true])
  })

  it('is asked again and again, and stays for as long as the page says so', () => {
    windowLeft()
    for (let n = 1; n <= 10; n++) {
      expect(checks()).toBe(n)
      view.hear(inWindow(true))
      vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS)
    }
    expect([mounted(), view.getSnapshot().windowSound]).toEqual([true, true])
  })

  it('a page that no longer answers is ended, after a second question', () => {
    windowLeft()
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS)
    expect([checks(), mounted()]).toEqual([2, true])
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS)
    expect([mounted(), view.getSnapshot().windowSound]).toEqual([false, false])
  })

  it('in the background a page may be suspended: no answer there does not end it, and the count starts again after', () => {
    windowLeft()
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS)
    view.background()
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS * 10)
    expect([mounted(), view.getSnapshot().windowSound]).toEqual([true, true])
    view.foreground()
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS * 2 - 1)
    expect(mounted()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(mounted()).toBe(false)
  })

  it('a window that closes in the background is still noticed', () => {
    windowLeft()
    view.background()
    const asked = checks()
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS)
    expect(checks()).toBe(asked + 1)
    view.hear(inWindow(false))
    expect([kinds().at(-1), view.getSnapshot().windowSound]).toEqual(['giveBackCamera', false])
  })

  it('that ended long before the app came back takes the page with it (planning#1777)', () => {
    windowLeft()
    view.background()
    view.hear(pip('inline'))
    // The page takes the give-back, so that it is not replaced for being silent.
    view.hear(answer(page.last()))
    vi.advanceTimersByTime(PIP_ENDED_AWAY_MS)
    view.foreground()
    expect(mounted()).toBe(false)
  })

  it('that ended just as the app came back leaves the page', () => {
    windowLeft()
    view.background()
    view.hear(pip('inline'))
    view.foreground()
    expect(mounted()).toBe(true)
  })

  it('the next camera takes the page, and the window closes', () => {
    windowLeft()
    const next = taken(2)
    expect(page.requests().map((r) => [r.kind, r.deviceId])).toEqual([['takeCamera', 1], ['takeCamera', 2]])
    expect(view.getSnapshot().windowSound).toBe(false)
    view.hear(inWindow(false))
    view.hear(answer(page.last()))
    view.hear(inWindow(false))
    vi.advanceTimersByTime(READY_VIEW_WINDOW_CHECK_MS * 5)
    expect([next.holder.heard, next.holder.lost, checks(), mounted()]).toEqual([[], [], 1, true])
  })

  it('another camera on the same screen closes it, as a swap always did', () => {
    ready()
    const { lease } = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    expect(lease.change({ config: config(2, true) })).toBe(true)
    expect(page.requests().map((r) => r.deviceId)).toEqual([1, 2])
    view.hear(answer(page.last()))
    lease.giveBack()
    expect(kinds().at(-1)).toBe('giveBackCamera')
  })

  it.each([
    ['one that is never offered this page', () => view.otherPlayer()],
    ['a camera page on a page of its own', () => view.ownPage()],
  ])('a player that opens elsewhere closes it, %s', (_name, open) => {
    windowLeft()
    open()
    expect([kinds().at(-1), view.getSnapshot().windowSound]).toEqual(['giveBackCamera', false])
  })

  it('beside another player no window is kept; once that one has left it is again', () => {
    ready()
    const other = view.otherPlayer()
    const first = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    first.lease.giveBack()
    expect(kinds()).toEqual(['takeCamera', 'giveBackCamera'])
    other()
    other()
    const second = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    second.lease.giveBack()
    expect(kinds()).toEqual(['takeCamera', 'giveBackCamera', 'takeCamera'])
  })

  it.each([
    ['20 s in the background', () => { view.background(); vi.setSystemTime(Date.now() + READY_VIEW_BACKGROUND_MS) }],
    ['a memory warning', () => view.memoryWarning()],
  ])('%s does not cut the window; the page goes when the window does', (_name, happens) => {
    windowLeft()
    happens()
    expect(mounted()).toBe(true)
    view.hear(inWindow(false))
    expect(mounted()).toBe(false)
  })

  it('the sound the window has is the one the camera had last', () => {
    ready()
    const { lease } = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    lease.setMuted(true)
    lease.giveBack()
    expect(view.getSnapshot()).toMatchObject({ mounted: true, windowSound: false })
  })
})

describe('the answer and the bound', () => {
  it('an answer that waits behind the timer on a busy thread still counts', () => {
    ready()
    const { holder } = taken()
    const mine = page.last()
    // The thread was held up: the timer is due, and the answer is already queued behind it.
    setTimeout(() => view.hear(answer(mine)), READY_VIEW_ANSWER_MS)
    vi.advanceTimersByTime(READY_VIEW_ANSWER_MS + 100)
    expect([holder.lost, holder.answered, mounted()]).toEqual([[], 1, true])
  })
})

describe('what the log says', () => {
  it('names the camera whenever there is one', () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    ready()
    taken(7)
    view.hear(answer(page.last(), { deviceId: null, refused: 'no token' }))
    const { lease } = taken(7)
    lease.change({ config: config(8) })
    view.pageEnded()
    expect(warn.mock.calls.map((call) => call[2])).toEqual([
      { tags: { deviceId: 7 }, reason: 'no token' },
      { tags: { deviceId: 8 }, why: 'ended', held: 'held' },
    ])
    warn.mockRestore()
  })
})

describe('the token', () => {
  it('goes to a page nobody holds; a camera page tells its own', () => {
    ready()
    view.renewToken('new token')
    expect(page.scripts).toEqual(['new token'])
    taken()
    view.renewToken('newer token')
    expect(page.scripts).not.toContain('newer token')
  })
})

describe('a window that ended with the app away, on a page nobody holds', () => {
  const inWindow = (open: boolean): string => JSON.stringify({ type: 'pipwindow', open })
  const ended = (at: number): string => JSON.stringify({ type: 'pipmode', mode: 'inline', at })
  function windowLeft(): void {
    ready()
    const lease = view.take({ config: config(1) }, new Holder())
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    lease?.giveBack()
  }
  const generation = (): number => view.getSnapshot().generation

  it('is built again although the app was away long enough to unload it', () => {
    windowLeft()
    view.background()
    view.hear(inWindow(false))
    vi.advanceTimersByTime(READY_VIEW_BACKGROUND_MS + PIP_ENDED_AWAY_MS)
    expect(view.getSnapshot().mounted).toBe(false)
    view.foreground()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(view.getSnapshot().mounted).toBe(true)
  })

  it('is judged by when the page saw it end, not by when it is heard', () => {
    windowLeft()
    view.background()
    const at = Date.now()
    vi.setSystemTime(at + PIP_ENDED_AWAY_MS * 2)
    const before = generation()
    view.hear(ended(at))
    view.foreground()
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(generation()).toBe(before + 1)
  })

  it('is replaced when that old word is only heard in front', () => {
    windowLeft()
    const before = generation()
    view.hear(ended(Date.now() - PIP_ENDED_AWAY_MS))
    vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    expect(generation()).toBe(before + 1)
  })
})

