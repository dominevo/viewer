/**
 * planning#1368 — the page that stays loaded between two cameras: who has it, whose words are passed on, and when it
 * is there at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EmbedConfig } from '../../embed-player-config.js'
import { buildPlayerEmbedConfig } from '../../embed-player-config.js'
import {
  READY_VIEW_ANSWER_MS,
  READY_VIEW_BACKGROUND_MS,
  READY_VIEW_BUILD_DELAY_MS,
  READY_VIEW_LOAD_MS,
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
    vi.advanceTimersByTime(1)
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
    vi.advanceTimersByTime(READY_VIEW_ANSWER_MS)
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
  it('stays with its camera, sends another one elsewhere, and gives back when the window closes', () => {
    ready()
    const { holder, lease } = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    lease.show()
    lease.giveBack()
    expect(page.requests().map((r) => r.kind)).toEqual(['takeCamera'])
    expect(view.getSnapshot()).toMatchObject({ mounted: true, shown: false, windowSound: true })
    expect(view.take({ config: config(2) }, new Holder())).toBeNull()
    const heard = holder.heard.length
    view.hear('still of camera 1')
    expect(holder.heard.length).toBe(heard)
    view.hear(pip('inline'))
    expect(page.requests().map((r) => r.kind)).toEqual(['takeCamera', 'giveBackCamera'])
    expect([view.getSnapshot().windowSound, view.isFree()]).toEqual([false, true])
  })

  it('another camera on the same screen leaves the window alone', () => {
    ready()
    const { lease } = taken()
    view.hear(answer(page.last()))
    view.hear(pip('picture-in-picture'))
    expect(lease.change({ config: config(2) })).toBe(false)
    expect(page.requests()).toHaveLength(1)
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
