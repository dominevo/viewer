/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the real host and the real player, with a web view of their own each: which one is on screen, what
 * each is told, and what an opening looks like when the ready page is there, silent, ended or away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../../app/i18n.js'
import { emitAppState, emitMemoryWarning, setTestAppState } from '../../../testing/app-state-control.js'
import { mountScreen } from '../../../testing/mount.js'
import { log } from '../../../lib/logger.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { useHubWordStore } from '../../../store/hub-word-store.js'
import { useServerScopeStore } from '../../../store/server-scope.js'
import { audioOwners } from '../../../audio/audio-owners.js'
import { noteLiveOpen, takeLiveOpen } from '../../live-open-intent.js'
import { LiveViewWebView } from '../../LiveViewWebView.js'
import type { LiveViewHandle, LiveViewProps } from '../../live-view-types.js'
import { ReadyViewHost } from '../ReadyViewHost.js'
import {
  READY_VIEW_ANSWER_MS,
  READY_VIEW_BACKGROUND_MS,
  READY_VIEW_BUILD_DELAY_MS,
  type ReadyViewLease,
} from '../ready-view.js'
import type { ReadyViewPort } from '../use-ready-view.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

/** Signed in: without a token there is nothing a page could be given. */
const auth = vi.hoisted((): { token: string | null } => ({ token: 'test-token' }))
vi.mock('../../../app/ServerProvider.js', async (original) => {
  const real = await original<typeof import('../../../app/ServerProvider.js')>()
  return { ...real, useServer: () => ({ ...real.useServer(), token: auth.token }) }
})
/** Marks the player's cover: it draws this inside. */
vi.mock('../../../components/camera/StreamPoster.js', async () => {
  const react = await import('react')
  return { StreamPoster: () => react.createElement('i', { 'data-testid': 'poster' }) }
})
/** Past the fade of the cover. */
const FADED_MS = 1_000
/** Whether the player's cover hides the picture. */
function covered(): boolean {
  const cover = document.querySelector('[data-testid="poster"]')?.parentElement ?? null
  return cover !== null && getComputedStyle(cover).opacity !== '0'
}

const talk = vi.hoisted((): { cameras: readonly number[] } => ({ cameras: [] }))
vi.mock('../../../data/use-cameras.js', async (original) => ({
  ...(await original<typeof import('../../../data/use-cameras.js')>()),
  useCameras: () => ({ data: [1, 7, 8].map((id) => ({ id, features: talk.cameras.includes(id) ? ['two-way-audio'] : [] })) }),
}))

interface PageProps {
  readonly source?: { readonly uri: string }
  readonly mediaCapturePermissionGrantType?: string
  readonly onShouldStartLoadWithRequest?: (request: { url: string }) => boolean
  readonly injectedJavaScriptBeforeContentLoaded?: string
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
  readonly onLoadStart?: () => void
  readonly onContentProcessDidTerminate?: () => void
  readonly onRenderProcessGone?: () => void
}
interface Page {
  props: PageProps
  scripts: string[]
  gone: boolean
}
/** Every web view ever mounted: one entry is one loaded document. */
const pages = vi.hoisted((): { all: Page[] } => ({ all: [] }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: PageProps, ref: React.Ref<object>) => {
    const [page] = react.useState((): Page => ({ props, scripts: [], gone: false }))
    page.props = props
    react.useEffect(() => {
      page.gone = false
      pages.all.push(page)
      return () => {
        page.gone = true
      }
    }, [page])
    react.useImperativeHandle(ref, () => ({
      injectJavaScript: (script: string) => void page.scripts.push(script),
      reload: () => undefined,
      stopLoading: () => undefined,
    }), [page])
    return react.createElement('iframe', { 'data-testid': 'page' })
  })
  return { WebView, default: WebView }
})

const isReadyPage = (page: Page): boolean => page.props.injectedJavaScriptBeforeContentLoaded?.includes('"waiting":true') === true
const onScreen = (): Page[] => pages.all.filter((page) => !page.gone)
const own = (): Page[] => onScreen().filter((page) => !isReadyPage(page))
function readyPage(): Page {
  const page = onScreen().find(isReadyPage)
  if (page === undefined) throw new Error('no ready page')
  return page
}
const say = (page: Page, message: object): void =>
  act(() => page.props.onMessage?.({ nativeEvent: { data: JSON.stringify(message) } }))
const tick = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

interface Asked {
  readonly kind: string
  readonly request: string
  readonly deviceId: number | null
}
function asked(page: Page): Asked[] {
  return page.scripts.flatMap((script) => {
    const found = /__dominevoEmbedPage\.(takeCamera|giveBackCamera)\((.*)\); true;$/.exec(script)
    if (found === null) return []
    const value = JSON.parse(found[2] ?? '')
    return [{ kind: found[1] ?? '', request: value.request, deviceId: value.config?.deviceId ?? null }]
  })
}
function answer(page: Page): void {
  const last = asked(page).at(-1)
  if (last === undefined) throw new Error('nothing asked')
  say(page, { type: 'pageCamera', request: last.request, deviceId: last.deviceId, caps: ['waiting'] })
}

const lease: { now: ReadyViewLease | null } = { now: null }
const placement = { box: { height: 200 }, at: { left: 0, top: 50 }, cover: { flex: 1 }, zoom: {} }
const port = (settled: boolean): ReadyViewPort => ({
  settled,
  placed: true,
  onBorrowed: (next) => {
    lease.now = next
    next?.place(placement)
  },
})

let show: (props: LiveViewProps | null) => void = () => undefined
let redraw: () => void = () => undefined
const player = React.createRef<LiveViewHandle>()
function App(): React.ReactElement {
  const [props, setProps] = React.useState<LiveViewProps | null>(null)
  const [, setDraws] = React.useState(0)
  React.useEffect(() => {
    show = setProps
    redraw = () => setDraws((n) => n + 1)
  }, [])
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(ReadyViewHost),
    props === null ? null : React.createElement(LiveViewWebView, { ...props, ref: player }),
  )
}
const open = (deviceId: number, more: Partial<LiveViewProps> = {}): void =>
  act(() => show({ deviceId, readyView: port(true), ...more }))
const leave = (): void => act(() => show(null))
const overlay: NonNullable<LiveViewProps['overlayBridge']> = {
  overlay: null,
  reservedSlots: {},
  controlsVisible: true, pictureOnly: false,
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
  livePaused: false,
  deviceInfo: null,
}
const hostView = (): HTMLElement | null => document.querySelector('[data-testid="ready-live-view"]')

/** One camera used and left, and the page loaded and waiting. */
function prepare(): void {
  mountScreen(React.createElement(App))
  open(1)
  leave()
  tick(READY_VIEW_BUILD_DELAY_MS)
  say(readyPage(), { type: 'pageCamera', request: null, deviceId: null, caps: ['waiting'] })
}

let info: ReturnType<typeof vi.spyOn>
const lines = (): unknown[] =>
  info.mock.calls.filter((call: readonly unknown[]) => call[0] === 'live:open').map((call: readonly unknown[]) => call[2])

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 9, 14, 12, 0, 0).getTime() })
  pages.all = []
  lease.now = null
  auth.token = 'test-token'
  talk.cameras = []
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
  setTestAppState('active')
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, readyLiveView: true } }))
  info = vi.spyOn(log, 'info')
  for (const id of [1, 7, 8]) takeLiveOpen(id)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the ready page', () => {
  it('stays on the page it was given, with the hub protocol chosen', () => {
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'hub' } }))
    prepare()
    const page = readyPage()
    const uri = page.props.source?.uri ?? ''
    expect(page.props.onShouldStartLoadWithRequest?.({ url: uri })).toBe(true)
    expect(page.props.onShouldStartLoadWithRequest?.({ url: 'https://elsewhere.example.test/' })).toBe(false)
  })

  it('has the microphone only while it shows a camera that takes talk, with the hub protocol chosen', () => {
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'hub' } }))
    talk.cameras = [7]
    prepare()
    const page = readyPage()
    const grant = (): string | undefined => page.props.mediaCapturePermissionGrantType
    expect(grant()).toBeUndefined()
    open(7)
    answer(page)
    expect(grant()).toBe('grant')
    open(8)
    expect(grant()).toBeUndefined()
    open(7)
    expect(grant()).toBe('grant')
    act(() => useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } })))
    expect(grant()).toBeUndefined()
  })

  it('is not there at the start, and is made after the first camera, which had its own page', () => {
    mountScreen(React.createElement(App))
    tick(60_000)
    expect(onScreen()).toHaveLength(0)
    open(1)
    expect([own().length, onScreen().length]).toEqual([1, 1])
    tick(60_000)
    expect(onScreen()).toHaveLength(1)
    leave()
    tick(READY_VIEW_BUILD_DELAY_MS)
    expect(isReadyPage(readyPage())).toBe(true)
  })

  it('one document serves camera after camera, and no other is loaded', () => {
    prepare()
    const page = readyPage()
    const loaded = pages.all.length
    open(7)
    answer(page)
    leave()
    answer(page)
    open(8)
    answer(page)
    expect(asked(page).map((a) => [a.kind, a.deviceId])).toEqual([['takeCamera', 7], ['giveBackCamera', null], ['takeCamera', 8]])
    expect([pages.all.length, readyPage() === page, own().length]).toEqual([loaded, true, 0])
  })

  it('shows once there is a picture and the camera page is at rest, and hides when it leaves', () => {
    prepare()
    const page = readyPage()
    open(7, { readyView: port(false) })
    answer(page)
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    expect(hostView()?.style.opacity).toBe('0')
    act(() => show({ deviceId: 7, readyView: port(true) }))
    expect(hostView()?.style.opacity).toBe('1')
    leave()
    expect(hostView()?.style.opacity).toBe('0')
  })

  it('is told the mute, the box and the overlay contract after the answer', () => {
    prepare()
    const page = readyPage()
    open(7, { muted: true, overlayBridge: overlay })
    const before = page.scripts.length
    answer(page)
    const after = page.scripts.slice(before).join('\n')
    for (const word of ['setMuted', 'setDeviceInfo', 'setLivePaused']) expect(after).toContain(word)
  })

  it('writes one opening with the press as its start, and says the page was ready', () => {
    prepare()
    const page = readyPage()
    info.mockClear()
    noteLiveOpen(7, 'list')
    vi.advanceTimersByTime(40)
    open(7)
    vi.advanceTimersByTime(20)
    answer(page)
    say(page, { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 0 })
    vi.advanceTimersByTime(300)
    say(page, { type: 'liveOpen', step: 'connected', deviceId: 7, pageMs: 300 })
    say(page, { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 300, signal: 'frame', served: 'mid' })
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    expect(lines()).toEqual([
      expect.objectContaining({ deviceId: 7, outcome: 'playing', clock: 'tap', pageLoadedMs: 60, drawnMs: 360, shownMs: 360, warmPage: true }),
    ])
    leave()
    expect(lines()).toHaveLength(1)
  })

  const DRAWN = { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 0, signal: 'frame' }

  it('a picture drawn behind the cover counts as shown when the camera page is at rest', () => {
    prepare()
    const page = readyPage()
    info.mockClear()
    noteLiveOpen(7, 'list')
    open(7, { readyView: port(false) })
    answer(page)
    vi.advanceTimersByTime(200)
    say(page, { ...DRAWN, pageMs: 200 })
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    expect(lines()).toEqual([])
    vi.advanceTimersByTime(400)
    act(() => show({ deviceId: 7, readyView: port(true) }))
    expect(lines()).toEqual([expect.objectContaining({ drawnMs: 200, shownMs: 600, totalMs: 200, warmPage: true })])
  })

  it('a picture nobody saw, on a page that was then lost, is not the one that ends the opening', () => {
    prepare()
    const page = readyPage()
    info.mockClear()
    noteLiveOpen(7, 'list')
    open(7, { readyView: port(false) })
    answer(page)
    say(page, DRAWN)
    act(() => page.props.onContentProcessDidTerminate?.())
    act(() => own()[0]?.props.onLoadStart?.())
    vi.advanceTimersByTime(900)
    say(own()[0]!, { ...DRAWN, pageMs: 900 })
    say(own()[0]!, { type: 'state', state: 'playing', deviceId: 7 })
    expect(lines()).toEqual([expect.objectContaining({ outcome: 'playing', warmPage: false, drawnMs: 900, shownMs: 900 })])
  })
})

describe('a page whose controls come later than its answer', () => {
  it('is told again what was dropped', () => {
    prepare()
    const page = readyPage()
    open(7, { muted: true, overlayBridge: overlay })
    answer(page)
    const before = page.scripts.length
    say(page, { type: 'controlsReady' })
    const after = page.scripts.slice(before).join('\n')
    for (const word of ['setMuted', 'setDeviceInfo', 'setLivePaused']) expect(after).toContain(word)
  })
})

describe('an opening the ready page cannot serve', () => {
  it('busy: another player has its own page at once', () => {
    prepare()
    open(7)
    answer(readyPage())
    mountScreen(React.createElement(LiveViewWebView, { deviceId: 8, readyView: port(true) }))
    expect(own()).toHaveLength(1)
  })

  it('silent: its own page after the bound, still one line, and that one says so', () => {
    prepare()
    info.mockClear()
    open(7)
    expect(own()).toHaveLength(0)
    tick(READY_VIEW_ANSWER_MS + 1)
    expect([own().length, lease.now]).toEqual([1, null])
    act(() => own()[0]?.props.onLoadStart?.())
    say(own()[0]!, { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 100 })
    say(own()[0]!, { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 200, signal: 'frame' })
    leave()
    expect(lines()).toEqual([expect.objectContaining({ deviceId: 7, outcome: 'playing', warmPage: false })])
  })

  it.each([
    ['iOS', 'onContentProcessDidTerminate'],
    ['Android', 'onRenderProcessGone'],
  ] as const)('ended by the system while playing (%s): the cover comes back over a page of its own', (_name, ended) => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    expect(covered()).toBe(true)
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    tick(FADED_MS)
    expect(covered()).toBe(false)
    act(() => page.props[ended]?.())
    expect(covered()).toBe(true)
    expect(own()).toHaveLength(1)
    expect(own()[0]?.props.injectedJavaScriptBeforeContentLoaded).toContain('"deviceId":7')
    expect(document.querySelector('[data-testid="ready-live-view"]')).toBeNull()
  })

  it('the switch goes off, as with a logout: the page is unloaded and the player goes on', () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    act(() => useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, readyLiveView: false } })))
    expect([page.gone, own().length]).toEqual([true, 1])
  })
})

describe('the own page after the ready one', () => {
  const isUnasked = (): boolean => own().at(-1)?.props.injectedJavaScriptBeforeContentLoaded?.includes('"unasked":true') === true

  it('is still opened for the person when the ready one never answered', () => {
    prepare()
    open(7)
    tick(READY_VIEW_ANSWER_MS + 1)
    expect(own()).toHaveLength(1)
    expect(isUnasked()).toBe(false)
  })

  it('wakes no camera when the ready one had opened it and is gone', () => {
    prepare()
    open(7)
    answer(readyPage())
    say(readyPage(), { type: 'state', state: 'playing' })
    act(() => readyPage().props.onContentProcessDidTerminate?.())
    expect(own()).toHaveLength(1)
    expect(isUnasked()).toBe(true)
  })
})

describe('changing camera on the page', () => {
  it('two quick changes end on the second one, whatever the first still says', () => {
    prepare()
    const page = readyPage()
    open(1)
    answer(page)
    open(7)
    const first = asked(page).at(-1)
    open(8)
    say(page, { type: 'pageCamera', request: first?.request, deviceId: 7, caps: ['waiting'] })
    say(page, { type: 'state', state: 'error', reason: 'of camera 7', deviceId: 7 })
    answer(page)
    say(page, { type: 'state', state: 'playing', deviceId: 8 })
    expect(asked(page).map((a) => a.deviceId)).toEqual([1, 7, 8])
    expect(own()).toHaveLength(0)
    expect(hostView()?.style.opacity).toBe('1')
  })

  it('ends what the app was still waiting for from the old camera', async () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    const stats = player.current?.getStats()
    open(8)
    await expect(stats).resolves.toBeNull()
  })

  it('with no way to take the next one the player opens its own page, under the cover', () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    tick(FADED_MS)
    expect(covered()).toBe(false)
    auth.token = null
    open(8)
    expect([own().length, covered(), asked(page).at(-1)?.kind]).toEqual([1, true, 'giveBackCamera'])
  })
})

describe('picture in picture', () => {
  /** Camera 7 plays in the window. */
  function inWindow(muted: boolean): Page {
    prepare()
    const page = readyPage()
    open(7, { muted: false })
    answer(page)
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    say(page, { type: 'pipmode', mode: 'picture-in-picture' })
    if (muted) open(7, { muted: true })
    return page
  }
  const lastAsked = (page: Page): unknown => [asked(page).at(-1)?.kind, asked(page).at(-1)?.deviceId]

  it('outlives its camera page and holds the sound until it ends', () => {
    const page = inWindow(false)
    leave()
    expect([audioOwners.held(), lastAsked(page)]).toEqual([['live'], ['takeCamera', 7]])
    say(page, { type: 'pipwindow', open: false })
    expect([audioOwners.held(), lastAsked(page)]).toEqual([[], ['giveBackCamera', null]])
  })

  it('muted before its camera page left, it holds no sound', () => {
    inWindow(true)
    leave()
    expect([audioOwners.held(), onScreen().length]).toEqual([[], 1])
  })

  it('the next camera closes it and has the page', () => {
    const page = inWindow(false)
    leave()
    open(8, { muted: false })
    expect([lastAsked(page), own().length, audioOwners.held()]).toEqual([['takeCamera', 8], 0, ['live']])
  })

  it('another camera on the same screen closes it too', () => {
    const page = inWindow(false)
    open(8, { muted: false })
    expect([lastAsked(page), own().length, audioOwners.held()]).toEqual([['takeCamera', 8], 0, ['live']])
  })

  it('a player that is not offered the page closes it, also without a sound of its own', () => {
    const page = inWindow(false)
    leave()
    open(8, { muted: true, readyView: undefined })
    expect([lastAsked(page), own().length, audioOwners.held()]).toEqual([['giveBackCamera', null], 1, []])
  })

  it('whatever else starts to sound closes it', () => {
    const page = inWindow(false)
    leave()
    let release: () => void = () => undefined
    act(() => void (release = audioOwners.claim('grid')))
    expect([lastAsked(page), audioOwners.held()]).toEqual([['giveBackCamera', null], ['grid']])
    act(() => release())
  })
})

describe('what the host passes on', () => {
  it('a memory warning', () => {
    prepare()
    act(() => emitMemoryWarning())
    tick(60_000)
    expect(onScreen()).toHaveLength(0)
  })

  it('the time in the background, and the return', () => {
    prepare()
    act(() => emitAppState('background'))
    tick(READY_VIEW_BACKGROUND_MS)
    expect(onScreen()).toHaveLength(0)
    act(() => emitAppState('active'))
    tick(READY_VIEW_BUILD_DELAY_MS)
    expect(onScreen()).toHaveLength(1)
  })

  it('a renewed token', () => {
    prepare()
    auth.token = 'renewed-token'
    act(() => redraw())
    expect(readyPage().scripts.join('\n')).toContain('setToken("renewed-token")')
  })

  it('another page is another document, also when nothing was drawn in between', () => {
    prepare()
    const page = readyPage()
    act(() => {
      page.props.onContentProcessDidTerminate?.()
      vi.advanceTimersByTime(READY_VIEW_BUILD_DELAY_MS)
    })
    expect([page.gone, readyPage() === page]).toEqual([true, false])
  })
})

describe('giving it back', () => {
  it('ends what the app was still waiting for', async () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    const stats = player.current?.getStats()
    leave()
    await expect(stats).resolves.toBeNull()
    expect(asked(page).at(-1)?.kind).toBe('giveBackCamera')
  })
})

describe('without the switch', () => {
  it('there is no host and no page but the player\'s own, before and after', () => {
    useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, readyLiveView: false } }))
    mountScreen(React.createElement(App))
    act(() => show({ deviceId: 7 }))
    expect([onScreen().length, own().length, hostView()]).toEqual([1, 1, null])
    leave()
    tick(60_000)
    expect(onScreen()).toHaveLength(0)
  })
})

describe('the tickets of the ready page', () => {
  const answers = (page: Page): string[] => page.scripts.filter((script) => script.includes('.ticketAnswer('))
  const ask = async (page: Page, requestId: string): Promise<void> => {
    say(page, { type: 'ticketRequest', requestId, reason: 'open' })
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
  }

  it('and what the hub says of itself is kept, with a camera page and without one', async () => {
    useServerScopeStore.getState().bind('hub-a')
    prepare()
    const page = readyPage()
    say(page, { type: 'hubWord', features: ['auto'] })
    expect(useHubWordStore.getState().features).toEqual(['auto'])
    open(7)
    answer(page)
    say(page, { type: 'hubWord', features: [] })
    expect(useHubWordStore.getState().features).toEqual([])
    useHubWordStore.setState({ serverId: null, features: null })
  })

  it('are given by its host, with a camera page and without one', async () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    await ask(page, 'p-1')
    leave()
    answer(page)
    await ask(page, 'p-2')
    expect(answers(page).map((script) => /p-\d/.exec(script)?.[0])).toEqual(['p-1', 'p-2'])
  })

  it('are spent on a data channel by its host too, with a camera page and without one', async () => {
    prepare()
    const page = readyPage()
    const offer = async (requestId: string): Promise<void> => {
      say(page, { type: 'channelRequest', requestId, ticket: 't', offer: 'o' })
      await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
    }
    open(7)
    answer(page)
    await offer('c-1')
    leave()
    answer(page)
    await offer('c-2')
    const scripts = page.scripts.filter((script) => script.includes('.channelAnswer('))
    expect(scripts.map((script) => /c-\d/.exec(script)?.[0])).toEqual(['c-1', 'c-2'])
  })
})
