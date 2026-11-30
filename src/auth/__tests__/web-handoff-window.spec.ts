/**
 * @vitest-environment jsdom
 *
 * The window half of the foreign-origin sign-in: who may answer, where the
 * answer goes, and what is left behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SIGNIN_CHANNEL,
  SIGNIN_MESSAGE,
  SIGNIN_POPUP_NAME,
  awaitSigninResult,
  forwardToOpener,
  runsInSigninPopup,
  stripCallbackQuery,
} from '../web-handoff-window.js'
import { PENDING_PREFIX } from '../web-handoff.js'
import { startWebSignin } from '../web-signin-flow.js'

const ORIGIN = window.location.origin

/** A same-origin BroadcastChannel stand-in: every instance on a name hears the others. */
class FakeChannel {
  static all: FakeChannel[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  closed = false
  constructor(readonly name: string) {
    FakeChannel.all.push(this)
  }
  postMessage(data: unknown): void {
    for (const other of FakeChannel.all) {
      if (other !== this && !other.closed && other.name === this.name) other.onmessage?.(new MessageEvent('message', { data }))
    }
  }
  close(): void {
    this.closed = true
  }
}
const liveChannels = (): number => FakeChannel.all.filter((c) => !c.closed).length

let popupFrame: HTMLIFrameElement
let otherFrame: HTMLIFrameElement
let popup: Window
let other: Window

function post(init: { origin: string; source: Window | null; data: unknown }): void {
  window.dispatchEvent(new MessageEvent('message', init))
}
const answer = (search: string): unknown => ({ type: SIGNIN_MESSAGE, search })

beforeEach(() => {
  FakeChannel.all = []
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  popupFrame = document.body.appendChild(document.createElement('iframe'))
  otherFrame = document.body.appendChild(document.createElement('iframe'))
  popup = popupFrame.contentWindow as Window
  other = otherFrame.contentWindow as Window
  window.localStorage.clear()
  window.name = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
  popupFrame.remove()
  otherFrame.remove()
  window.history.replaceState(null, '', '/')
})

describe('awaitSigninResult', () => {
  it('takes an answer from this origin sent by the popup', async () => {
    const wait = awaitSigninResult(popup, 'st')
    post({ origin: ORIGIN, source: popup, data: answer('?code=a&state=st') })
    expect(await wait.done).toBe('?code=a&state=st')
  })

  it('ignores a message from another origin', async () => {
    vi.useFakeTimers()
    const wait = awaitSigninResult(popup, 'st', 1000)
    post({ origin: 'https://evil.example', source: popup, data: answer('?code=stolen&state=st') })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await wait.done).toBeNull()
  })

  it('ignores a message from another window, even on this origin', async () => {
    vi.useFakeTimers()
    const wait = awaitSigninResult(popup, 'st', 1000)
    post({ origin: ORIGIN, source: other, data: answer('?code=stolen&state=st') })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await wait.done).toBeNull()
  })

  it('ignores a message that is not the callback forward', async () => {
    vi.useFakeTimers()
    const wait = awaitSigninResult(popup, 'st', 1000)
    post({ origin: ORIGIN, source: popup, data: { type: 'other', search: '?code=a&state=st' } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await wait.done).toBeNull()
  })

  it('does not end when the popup reads as closed (a hub COOP does that from the first moment), only by timeout', async () => {
    vi.useFakeTimers()
    const closedPopup = Object.assign(Object.create(popup), { closed: true }) as Window
    const wait = awaitSigninResult(closedPopup, 'st', 5000)
    let settled = false
    void wait.done.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(4000)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await wait.done).toBeNull()
  })

  it('ends on cancel, and leaves no listener or channel behind', async () => {
    const wait = awaitSigninResult(popup, 'st')
    expect(liveChannels()).toBe(1)
    wait.cancel()
    expect(await wait.done).toBeNull()
    expect(liveChannels()).toBe(0)
    post({ origin: ORIGIN, source: popup, data: answer('?code=late&state=st') })
  })

  it('hears the channel when the opener was severed, but only for its own state', async () => {
    const wait = awaitSigninResult(popup, 'st')
    const sender = new FakeChannel(SIGNIN_CHANNEL)
    sender.postMessage(answer('?code=old&state=previous-run'))
    sender.postMessage(answer('?code=b&state=st'))
    expect(await wait.done).toBe('?code=b&state=st')
  })
})

describe('the popup side', () => {
  it('knows its own window by name, opener or not', () => {
    expect(runsInSigninPopup()).toBe(false)
    window.name = SIGNIN_POPUP_NAME
    expect(runsInSigninPopup()).toBe(true)
  })

  it('posts to the opener at THIS origin only, over the channel too, and closes', () => {
    const postMessage = vi.fn()
    Object.defineProperty(window, 'opener', { value: { postMessage }, configurable: true })
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const heard: unknown[] = []
    const listener = new FakeChannel(SIGNIN_CHANNEL)
    listener.onmessage = (e) => heard.push(e.data)
    forwardToOpener('?code=a&state=st')
    expect(postMessage).toHaveBeenCalledWith(answer('?code=a&state=st'), ORIGIN)
    expect(heard).toEqual([answer('?code=a&state=st')])
    expect(close).toHaveBeenCalled()
    Object.defineProperty(window, 'opener', { value: null, configurable: true })
  })

  it('still forwards over the channel when the opener is severed', () => {
    Object.defineProperty(window, 'opener', { value: null, configurable: true })
    vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const heard: unknown[] = []
    const listener = new FakeChannel(SIGNIN_CHANNEL)
    listener.onmessage = (e) => heard.push(e.data)
    forwardToOpener('?code=a&state=st')
    expect(heard).toHaveLength(1)
  })
})

describe('stripCallbackQuery', () => {
  it('returns the query and removes it from the address bar', () => {
    window.history.replaceState(null, '', '/auth/callback?code=secret&state=st')
    expect(stripCallbackQuery()).toBe('?code=secret&state=st')
    expect(window.location.search).toBe('')
    expect(window.location.pathname).toBe('/auth/callback')
  })
})

describe('startWebSignin', () => {
  const HUB = 'https://hub.example'
  const okBody = JSON.stringify({
    result: { data: { json: { token: 'tok', refreshToken: 'ref', user: { id: '1', username: 'u', isAdmin: false } } } },
  })
  const pendingKeys = (): string[] =>
    Object.keys(window.localStorage).filter((k) => k.startsWith(PENDING_PREFIX))

  function fakePopup(): { win: Window; navigated: () => string } {
    const location = { href: 'about:blank' }
    return { win: { location, close: vi.fn() } as unknown as Window, navigated: () => location.href }
  }
  const stateOf = (url: string): string => new URL(url).searchParams.get('state') ?? ''

  it('opens the popup synchronously, points it at the hub, and signs in on the forwarded code', async () => {
    const p = fakePopup()
    const open = vi.spyOn(window, 'open').mockReturnValue(p.win)
    const run = startWebSignin({ hubUrl: HUB, fetchFn: async () => new Response(okBody) })
    expect(open).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(p.navigated()).toContain('/auth/app/signin'))
    const state = stateOf(p.navigated())
    expect(pendingKeys()).toHaveLength(1)
    post({ origin: ORIGIN, source: p.win, data: answer(`?code=c1&state=${state}`) })
    expect(await run.done).toEqual({ kind: 'signed-in', token: 'tok', refreshToken: 'ref' })
    expect(pendingKeys()).toHaveLength(0)
    expect(liveChannels()).toBe(0)
  })

  it('completes through the channel when the opener is severed', async () => {
    const p = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(p.win)
    const run = startWebSignin({ hubUrl: HUB, fetchFn: async () => new Response(okBody) })
    await vi.waitFor(() => expect(p.navigated()).toContain('/auth/app/signin'))
    const state = stateOf(p.navigated())
    new FakeChannel(SIGNIN_CHANNEL).postMessage(answer(`?code=c1&state=${state}`))
    expect(await run.done).toMatchObject({ kind: 'signed-in' })
    expect(pendingKeys()).toHaveLength(0)
  })

  it('refuses an answer for another state and clears its entry', async () => {
    const p = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(p.win)
    let called = false
    const run = startWebSignin({ hubUrl: HUB, fetchFn: async () => ((called = true), new Response(okBody)) })
    await vi.waitFor(() => expect(p.navigated()).toContain('/auth/app/signin'))
    const state = stateOf(p.navigated())
    post({ origin: ORIGIN, source: p.win, data: answer(`?error=cancelled&state=${state}`) })
    expect(await run.done).toEqual({ kind: 'dismissed' })
    expect(called).toBe(false)
    expect(pendingKeys()).toHaveLength(0)
  })

  it('names a refused code, and leaves nothing pending', async () => {
    const p = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(p.win)
    const run = startWebSignin({ hubUrl: HUB, fetchFn: async () => new Response('{}', { status: 401 }) })
    await vi.waitFor(() => expect(p.navigated()).toContain('/auth/app/signin'))
    post({ origin: ORIGIN, source: p.win, data: answer(`?code=c&state=${stateOf(p.navigated())}`) })
    expect(await run.done).toEqual({ kind: 'error', error: 'expired' })
    expect(pendingKeys()).toHaveLength(0)
  })

  it('cancel ends the run with one listener and one entry both gone', async () => {
    const p = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(p.win)
    const add = vi.spyOn(window, 'addEventListener')
    const run = startWebSignin({ hubUrl: HUB })
    await vi.waitFor(() => expect(p.navigated()).toContain('/auth/app/signin'))
    expect(add.mock.calls.filter(([type]) => type === 'message')).toHaveLength(1)
    expect(pendingKeys()).toHaveLength(1)
    run.cancel()
    expect(await run.done).toEqual({ kind: 'dismissed' })
    expect(pendingKeys()).toHaveLength(0)
    expect(liveChannels()).toBe(0)
  })

  it('cancel before the hub URL is built still leaves nothing behind', async () => {
    const p = fakePopup()
    vi.spyOn(window, 'open').mockReturnValue(p.win)
    const run = startWebSignin({ hubUrl: HUB })
    run.cancel()
    expect(await run.done).toEqual({ kind: 'dismissed' })
    expect(pendingKeys()).toHaveLength(0)
    expect(liveChannels()).toBe(0)
  })

  it('leaves this tab for the hub when the popup is blocked', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, origin: ORIGIN, assign })
    const run = startWebSignin({ hubUrl: HUB })
    expect(await run.done).toEqual({ kind: 'redirected' })
    expect(assign).toHaveBeenCalledTimes(1)
    expect(String(assign.mock.calls[0]?.[0])).toContain(`redirect=${encodeURIComponent(`${ORIGIN}/auth/callback`)}`)
    expect(pendingKeys()).toHaveLength(1)
  })
})

