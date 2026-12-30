/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://hub.test/" }
 *
 * planning#1368 — the live page inside a notification, opened by its address as the notification opens it: no host, one
 * camera, a login that ends. With `live=hub` its picture comes over the hub's media connection, for which it gets the
 * tickets itself. The media player is held here; the connection to the hub is the real one, up to the socket.
 */
import type { HubLink } from '@dominevo/ui-library/media-player'
import { act, render } from '@testing-library/react'
import { createElement, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeBase64UrlJson } from '../../embed/share-url'
import { pageWords } from '../../live-media/page-words'
import { EmbedGridPage } from '../EmbedGridPage'
import { hubs } from './fake-hub'
import { FakePeer, HUB, installBrowser, removeBrowser, said, settle } from './player-page-harness'

interface HeldPlayer {
  readonly link: HubLink
  readonly camera: number
  readonly isMuted: boolean
  readonly isAsked: boolean
  readonly reconnectSignal: number
  readonly posterUrl?: string
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onState: (state: object) => void
}
const held = vi.hoisted(() => ({ player: null as HeldPlayer | null }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => ({
  ...(await original<object>()),
  MediaLivePlayer: (props: HeldPlayer) => {
    held.player = props
    useEffect(() => () => void (held.player = null), [])
    return createElement('video', { ref: props.onVideoElement, 'data-media': props.camera })
  },
}))

const CAMERA = 7
const MINT = `${HUB}/trpc/auth.mintSocketTicket`
const WORDS = pageWords('en')
const login = (talk: boolean): string => `e30.${encodeBase64UrlJson({ kind: 'live-view', deviceId: CAMERA, talk })}.sig`

/** What the hub answers to a ticket question. */
let hubGives: () => Response
let asked: { readonly url: string; readonly init?: RequestInit }[] = []
let sockets: string[] = []
/** What the page told the notification it is in. */
let told: Record<string, unknown[]> = {}
const ticket = (): Response => new Response(JSON.stringify({ result: { data: { json: { ticket: 'one-ticket' } } } }))
const over = (): Response =>
  new Response(JSON.stringify({ error: { json: { data: { code: 'UNAUTHORIZED' } } } }), { status: 401 })

async function open(more: string, talk = false): Promise<void> {
  const query = `?mode=grid&v=1&devices=${CAMERA}&layout=auto&q=auto&names=0&chrome=watch${more}`
  history.replaceState(null, '', `/viewer/dominevo/embed/index.html${query}#t=${login(talk)}`)
  render(createElement(EmbedGridPage))
  // What a step brings to the page is drawn when it ends.
  for (let step = 0; step < 4; step++) await settle()
}
const player = (): HeldPlayer => {
  if (held.player === null) throw new Error('no media player')
  return held.player
}
const note = (): string | null => document.querySelector('[data-device-id] [role="status"]')?.textContent ?? null
const button = (label: string): HTMLElement | null => document.querySelector(`[aria-label="${label}"]`)
const again = (): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find((found) => found.textContent === 'Retry')
const plays = (): void => act(() => player().onState({ state: 'playing' }))
const mints = (): number => asked.filter(({ url }) => url === MINT).length
/** The connection ended, and the player asks for another one. */
const connectsAgain = async (): Promise<void> => {
  const { link } = player()
  link.close()
  await act(async () => void link.acquire({ atOnce: true }))
  await settle(100)
}

beforeEach(() => {
  installBrowser()
  held.player = null
  hubGives = ticket
  asked = []
  sockets = []
  told = { dominevoLiveAudio: [], dominevoLiveTalk: [], dominevoLiveTiming: [] }
  // Nobody listens to a page in a notification but the notification's own handlers.
  Reflect.deleteProperty(window, 'ReactNativeWebView')
  vi.stubGlobal('webkit', {
    messageHandlers: Object.fromEntries(
      Object.entries(told).map(([name, list]) => [name, { postMessage: (body: unknown) => void list.push(body) }]),
    ),
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    asked.push({ url: String(url), init })
    if (String(url) === MINT) return hubGives()
    return new Response(null, { status: String(url).endsWith('/live-ws') ? 204 : 503 })
  }))
  vi.stubGlobal('WebSocket', class extends EventTarget {
    readyState = 0
    constructor(url: string) {
      super()
      sockets.push(url)
    }
    close(): void {}
    send(): void {}
  })
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
})
afterEach(() => {
  removeBrowser()
  history.replaceState(null, '', '/')
})

describe('the live page of a notification, without live=hub', () => {
  it.each(['', '&live=webrtc', '&live=other'])('plays over WebRTC as it always did: "%s"', async (more) => {
    await open(more)
    expect(held.player).toBeNull()
    expect(document.querySelectorAll('video')).toHaveLength(1)
    expect(FakePeer.all.length).toBeGreaterThan(0)
    expect(mints()).toBe(0)
    expect(sockets).toEqual([])
    expect(window.__dominevoEmbedPage).toBeUndefined()
  })
})

describe('the live page of a notification, with live=hub', () => {
  it('gets its own ticket with its own login, once, and asks no host for anything', async () => {
    await open('&live=hub')
    expect(player().camera).toBe(CAMERA)
    expect(mints()).toBe(1)
    expect(new Headers(asked.find(({ url }) => url === MINT)?.init?.headers).get('authorization')).toBe(`Bearer ${login(false)}`)
    expect(sockets).toHaveLength(1)
    expect(sockets[0]).toMatch(/^wss:\/\/hub\.test\//)
    expect(FakePeer.all).toEqual([])
    expect(said).toEqual([])
    expect(location.hash).toBe('')
  })

  it('wakes a camera on battery: opening the notification is the person asking', async () => {
    await open('&live=hub')
    expect(player().isAsked).toBe(true)
  })

  it.each(['battery-asleep', 'battery-unavailable'])('offers to ask again when the camera did not wake: %s', async (reason) => {
    await open('&live=hub')
    plays()
    act(() => player().onState({ state: 'trying-again', reason: 'frozen', isLong: false }))
    expect(player().isAsked).toBe(false)
    expect(again()).toBeUndefined()
    act(() => player().onState({ state: 'error', reason, isFinal: false }))
    const before = player().reconnectSignal
    act(() => again()?.click())
    expect(player().reconnectSignal).toBeGreaterThan(before)
    expect(player().isAsked).toBe(true)
  })

  it('has the still at once, before the connection stands', async () => {
    const { answers } = await import('./fake-hub')
    answers.set('snapshot.getSnapshotLinks', () => [{ deviceId: CAMERA, url: '/still.jpg' }])
    await open('&live=hub')
    expect(player().posterUrl).toMatch(/still\.jpg/)
  })

  it('starts the sound with the picture, once, and leaves it off when the person turned it off', async () => {
    await open('&live=hub')
    expect(told.dominevoLiveAudio).toEqual([])
    plays()
    expect(told.dominevoLiveAudio).toEqual([{ deviceId: CAMERA, muted: false }])
    act(() => window.__dominevoGrid?.setAudioOn([CAMERA]))
    expect(player().isMuted).toBe(false)
    act(() => window.__dominevoGrid?.setAudioOn([]))
    act(() => player().onState({ state: 'trying-again', reason: 'frozen', isLong: false }))
    plays()
    expect(told.dominevoLiveAudio).toHaveLength(1)
  })

  it('tells the notification when the first picture is there', async () => {
    await open('&live=hub')
    const video = document.querySelector('video')
    if (video === null) throw new Error('no video')
    Object.defineProperty(video, 'videoWidth', { value: 640 })
    Object.defineProperty(video, 'videoHeight', { value: 360 })
    act(() => void video.dispatchEvent(new Event('playing')))
    expect(told.dominevoLiveTiming).toContainEqual(expect.objectContaining({ step: 'first-frame' }))
  })

  it.each([[false, false], [true, true]])('has a talk button only where its login lets it talk: %s', async (talk, isThere) => {
    await open('&live=hub', talk)
    expect(button('Talk') !== null).toBe(isThere)
  })

  it('says in words of its own what is wrong, and goes on trying the same way', async () => {
    await open('&live=hub')
    act(() => player().onState({ state: 'trying-again', reason: 'no-connection', isLong: false }))
    expect(note()).toBe(WORDS['no-connection'])
    act(() => player().onState({ state: 'error', reason: 'battery-asleep', isFinal: false }))
    expect(note()).toBe(WORDS['battery-asleep'])
    await settle(60_000)
    expect(FakePeer.all).toEqual([])
  })

  it('says it above the buttons, which stay on this page', async () => {
    await open('&live=hub')
    act(() => player().onState({ state: 'error', reason: 'battery-asleep', isFinal: false }))
    expect(document.querySelector('[data-device-id] [role="status"]')?.parentElement?.className).toContain('pb-14')
  })

  it('ends when its login does: says so, lets the picture and the connection go, and asks nothing more', async () => {
    await open('&live=hub', true)
    plays()
    const letsGo = vi.spyOn(player().link, 'close')
    hubGives = over
    await connectsAgain()
    // Once by the end of the connection above, once by the page.
    expect(letsGo).toHaveBeenCalledTimes(2)
    expect(held.player).toBeNull()
    expect(document.querySelector('video')).toBeNull()
    expect(note()).toBe(WORDS['view-over'])
    expect(button('Talk')).toBeNull()
    const before = [asked.length, sockets.length]
    act(() => window.__dominevoGrid?.reconnect())
    await settle(120_000)
    expect([mints(), sockets.length]).toEqual([2, before[1]])
    expect(note()).toBe(WORDS['view-over'])
    expect(FakePeer.all).toEqual([])
  })

  it('takes a connection the hub cut for one to make again, as long as the login holds', async () => {
    await open('&live=hub')
    await connectsAgain()
    expect(mints()).toBe(2)
    expect(held.player).not.toBeNull()
    expect(note()).toBeNull()
  })

  it('writes neither its login nor a ticket anywhere', async () => {
    const lines: unknown[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...line: unknown[]) => void lines.push(line))
    }
    await open('&live=hub')
    hubGives = over
    await connectsAgain()
    const all = JSON.stringify([lines, said, told])
    expect(all).not.toContain('one-ticket')
    expect(all).not.toContain(login(false))
    expect(hubs).toHaveLength(1)
  })
})
