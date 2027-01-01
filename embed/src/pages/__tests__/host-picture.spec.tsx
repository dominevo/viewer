/**
 * planning#1794 — the player page over a live picture that the host draws, mounted: the WebRTC player is the real one,
 * the media player is held here, and the host is its words.
 */
import { act } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config, FakePeer, installBrowser, openPage, removeBrowser, said, settle, videoElement } from './player-page-harness'

interface HeldPlayer {
  readonly start?: object
  readonly isMuted?: boolean
  readonly onVideoElement: (video: HTMLVideoElement | null) => void
  readonly onSession: (session: object | null) => void
  readonly onState: (state: object) => void
}
const held = vi.hoisted(() => ({ props: null as HeldPlayer | null }))

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
vi.mock('@dominevo/ui-library/media-player', async (original) => {
  const real = await original<typeof import('@dominevo/ui-library/media-player')>()
  const { useEffect } = await import('react')
  function Held(props: HeldPlayer) {
    held.props = props
    useEffect(
      () => () => {
        props.onSession(null)
        held.props = null
      },
      // Once, at the end: what the library does when its view goes.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    )
    return createElement('video', { ref: props.onVideoElement })
  }
  return { ...real, MediaLivePlayer: Held }
})

const A = 7

/** What the page's player was told to do. */
let done: unknown[][] = []

beforeEach(() => {
  installBrowser()
  held.props = null
  done = []
  URL.createObjectURL = () => 'blob:picture'
  URL.revokeObjectURL = () => undefined
  vi.stubGlobal('MediaSource', class extends EventTarget { static isTypeSupported = (): boolean => true })
  // jsdom counts no frames.
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(removeBrowser)

const hosted = (more: object = {}): object =>
  config(A, { media: true, picture: 'host', pictureSound: 'host', target: { kind: 'profile', profile: 'mid' }, ...more })

const controls = (): NonNullable<typeof window.__dominevoEmbed> => {
  if (window.__dominevoEmbed === undefined) throw new Error('no controls')
  return window.__dominevoEmbed
}
const receiver = (): { say: (word: object) => void } | undefined => Reflect.get(window, '__dominevoEmbedPicture')
const hostSays = (word: object): void =>
  act(() => {
    const found = receiver()
    if (found === undefined) throw new Error('the page takes no words')
    found.say({ deviceId: A, of: 1_000, ...word })
  })
const hostPlays = (): void => hostSays({ type: 'picture.state', state: 'playing' })

const player = (): HeldPlayer => {
  if (held.props === null) throw new Error('the page has no player of its own')
  return held.props
}
/** The page's player has its session and then its picture. */
async function pagePlays(): Promise<void> {
  const record = (name: string) => new Proxy({}, { get: (_t, command) => (...args: unknown[]) => void done.push([name, command, ...args]) })
  act(() => {
    player().onSession({ timeline: record('timeline'), clip: record('clip'), talk: record('talk'), setMuted: () => undefined, setQuality: () => undefined })
    player().onState({ state: 'playing' })
  })
  await settle()
}

const messages = (type: string): object[] => said.filter((m) => m.type === type)
const lastWant = (): unknown => messages('picture.want').at(-1)
const states = (): unknown[] => messages('state').map((m) => Reflect.get(m, 'state'))
const surface = (): HTMLElement => {
  const found = document.querySelector('[data-testid="over-picture"]')?.parentElement
  if (!found) throw new Error('no surface')
  return found
}
const isTransparent = (): boolean => surface().style.background === 'transparent'
const pagePicture = (): HTMLElement | null => document.querySelector('[data-testid="page-picture"]')

describe('a page that draws its own picture', () => {
  it.each([
    ['without the word', { media: true }],
    ['without the media connection', { picture: 'host' }],
  ])('%s takes no words of a host and asks it for nothing', async (_name, more) => {
    await openPage(config(A, more))
    await settle(1_000)
    expect(receiver()).toBeUndefined()
    expect(said.filter((m) => String(m.type).startsWith('picture.'))).toEqual([])
    expect(isTransparent()).toBe(false)
    expect(document.body.style.background).toBe('')
  })

  it('in a browser ignores the word', async () => {
    vi.stubGlobal('ReactNativeWebView', undefined)
    await openPage(hosted())
    expect(player()).toBeDefined()
    expect(receiver()).toBeUndefined()
  })
})

describe('a page over a picture of the host', () => {
  it('draws nothing, opens nothing, lets the host through and asks it for the picture', async () => {
    await openPage(hosted())
    await settle(1_000)
    expect(held.props).toBeNull()
    expect(document.querySelector('video')).toBeNull()
    expect(FakePeer.all).toEqual([])
    expect(isTransparent()).toBe(true)
    expect(document.documentElement.style.background).toBe('transparent')
    expect(document.body.style.background).toBe('transparent')
    expect(messages('picture.want')).toEqual([
      { type: 'picture.want', by: 'host', deviceId: A, intent: 'play', quality: 'mid', muted: true, seq: expect.any(Number) },
    ])
  })

  it('tells the host what it always did, from the host’s words', async () => {
    await openPage(hosted())
    hostPlays()
    expect(states()).toEqual(['playing'])
    expect(messages('liveOpen').map((m) => Reflect.get(m, 'step'))).toEqual(['ready', 'transport', 'drawn'])
    hostSays({ type: 'picture.state', state: 'ended', reason: 'connection-lost' })
    expect(messages('state').at(-1)).toMatchObject({ state: 'error', message: 'connection-lost', retry: 'page', deviceId: A })
  })

  /** planning#1368 — today's binaries: their picture cannot be heard. */
  it('plays the sound itself for a host that cannot, and lets the host draw again when the sound is off', async () => {
    await openPage(hosted({ muted: false, pictureSound: undefined }))
    await settle()
    expect(lastWant()).toMatchObject({ by: 'page', muted: true })
    hostPlays()
    expect(isTransparent()).toBe(true)
    await pagePlays()
    expect(isTransparent()).toBe(false)
    expect(player().isMuted).toBe(false)
    act(() => controls().setMuted(true))
    await settle()
    expect(lastWant()).toMatchObject({ by: 'host', muted: true })
  })

  it('shows a recording with its own player, unseen and unheard until it has a picture, and goes back', async () => {
    await openPage(hosted({ muted: false }))
    hostPlays()
    act(() => controls().seek(1_000_000))
    await settle()
    expect(player().start).toEqual({ kind: 'recorded', atMs: 1_000_000 })
    expect(player().isMuted).toBe(true)
    expect(pagePicture()?.style.opacity).toBe('0')
    expect(isTransparent()).toBe(true)
    expect(lastWant()).toMatchObject({ by: 'page', muted: true })
    expect(messages('picture.pageShows')).toEqual([])
    expect(messages('recState')).toEqual([])

    await pagePlays()
    expect(pagePicture()?.style.opacity).toBe('1')
    expect(isTransparent()).toBe(false)
    expect(document.body.style.background).toBe('')
    expect(player().isMuted).toBe(false)
    expect(messages('picture.pageShows')).toEqual([{ type: 'picture.pageShows', deviceId: A }])

    act(() => controls().goLive())
    await settle()
    // The last picture stays, unheard, until the host has its own.
    expect(player().isMuted).toBe(true)
    expect(isTransparent()).toBe(false)
    expect(lastWant()).toMatchObject({ by: 'host', muted: false })
    hostPlays()
    await settle()
    expect(held.props).toBeNull()
    expect(isTransparent()).toBe(true)
    expect(messages('recState').at(-1)).toMatchObject({ state: 'live' })
  })

  it('has no frame to give of the host’s picture, and says so', async () => {
    await openPage(hosted())
    hostPlays()
    act(() => controls().snapshot('s1'))
    act(() => controls().startLiveCapture())
    expect(messages('snapshotError')).toEqual([{ type: 'snapshotError', id: 's1', message: 'no frame' }])
    expect(messages('liveCaptureError')).toEqual([{ type: 'liveCaptureError', message: 'no video' }])
    act(() => controls().seek(1_000_000))
    await settle()
    // The player's element is there and could be drawn, but it is unseen: it is not the picture.
    Object.defineProperties(videoElement(), { videoWidth: { value: 640 }, videoHeight: { value: 360 } })
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => ({ drawImage: () => undefined }),
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AA==')
    act(() => controls().snapshot('s2'))
    expect(messages('snapshotError').at(-1)).toMatchObject({ id: 's2' })
    await pagePlays()
    act(() => controls().snapshot('s3'))
    expect(messages('snapshot').at(-1)).toMatchObject({ id: 's3' })
  })

  it('talks with a player of its own, and hands the picture back when the talk is over', async () => {
    await openPage(hosted())
    hostPlays()
    act(() => controls().setMic(true))
    await settle()
    expect(messages('micState').at(-1)).toMatchObject({ state: 'starting' })
    expect(lastWant()).toMatchObject({ by: 'page' })
    expect(done).toEqual([])
    await pagePlays()
    expect(done).toContainEqual(['talk', 'start'])
    act(() => controls().setMic(false))
    await settle()
    expect(lastWant()).toMatchObject({ by: 'host' })
  })

  it('draws live boxes only while the host presents another picture', async () => {
    await openPage(hosted({ overlay: { layers: ['objects'] } }))
    const boxes = (): Element | null => document.querySelector('[data-testid="tile-box-layers"]')
    hostPlays()
    expect(boxes()).toBeNull()
    hostSays({ type: 'picture.presented', momentMs: 5, streamMs: 1, sentAtMs: Date.now() })
    expect(boxes()).not.toBeNull()
    await settle(2_000)
    expect(boxes()).toBeNull()
  })

  it('keeps the word on the picture that is seen, and unmutes its own player only with its picture', async () => {
    await openPage(hosted())
    hostPlays()
    const muted: boolean[] = []
    act(() => controls().seek(1_000_000))
    await settle()
    act(() => player().onSession({ setMuted: (next: boolean) => void muted.push(next), setQuality: () => undefined }))
    act(() => controls().setMuted(false))
    expect(muted).toEqual([true])
    act(() => player().onState({ state: 'connecting' }))
    expect(states()).toEqual(['playing'])
    await pagePlays()
    act(() => controls().goLive())
    act(() => player().onState({ state: 'connecting' }))
    expect(states()).toEqual(['playing', 'playing'])
  })

  it.each(['error', 'trying-again'])('shows its own failure to open a recording: %s', async (word) => {
    await openPage(hosted())
    hostPlays()
    act(() => controls().seek(1_000_000))
    await settle()
    act(() => player().onState({ state: word, reason: 'late', isLong: false }))
    expect(pagePicture()?.style.opacity).toBe('1')
    expect(isTransparent()).toBe(false)
    expect(states().at(-1)).toBe('error')
  })

  it('takes no words once the camera is given back', async () => {
    await openPage(hosted())
    act(() => window.__dominevoEmbedPage?.giveBackCamera({ request: 'r' }))
    await settle()
    expect(receiver()).toBeUndefined()
    expect(document.body.style.background).toBe('')
  })
})
