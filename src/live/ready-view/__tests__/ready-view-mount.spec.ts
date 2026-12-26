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
import { mountScreen } from '../../../testing/mount.js'
import { log } from '../../../lib/logger.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { noteLiveOpen, takeLiveOpen } from '../../live-open-intent.js'
import { LiveViewWebView } from '../../LiveViewWebView.js'
import type { LiveViewHandle, LiveViewProps } from '../../live-view-types.js'
import { ReadyViewHost } from '../ReadyViewHost.js'
import { READY_VIEW_ANSWER_MS, READY_VIEW_BUILD_DELAY_MS, type ReadyViewLease } from '../ready-view.js'
import type { ReadyViewPort } from '../use-ready-view.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

/** Signed in: without a token there is nothing a page could be given. */
vi.mock('../../../app/ServerProvider.js', async (original) => {
  const real = await original<typeof import('../../../app/ServerProvider.js')>()
  return { ...real, useServer: () => ({ ...real.useServer(), token: 'test-token' }) }
})

interface PageProps {
  readonly injectedJavaScriptBeforeContentLoaded?: string
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
  readonly onLoadStart?: () => void
  readonly onContentProcessDidTerminate?: () => void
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
    }))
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
const player = React.createRef<LiveViewHandle>()
function App(): React.ReactElement {
  const [props, setProps] = React.useState<LiveViewProps | null>(null)
  React.useEffect(() => {
    show = setProps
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
  controlsVisible: true,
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
    leave()
    expect(lines()).toEqual([
      expect.objectContaining({ deviceId: 7, outcome: 'playing', clock: 'tap', pageLoadedMs: 60, drawnMs: 360, warmPage: true }),
    ])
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
    tick(READY_VIEW_ANSWER_MS)
    expect([own().length, lease.now]).toEqual([1, null])
    act(() => own()[0]?.props.onLoadStart?.())
    say(own()[0]!, { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 100 })
    say(own()[0]!, { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 200, signal: 'frame' })
    leave()
    expect(lines()).toEqual([expect.objectContaining({ deviceId: 7, outcome: 'playing', warmPage: false })])
  })

  it('ended by the system while playing: the cover comes back over a page of its own', () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    say(page, { type: 'state', state: 'playing', deviceId: 7 })
    act(() => page.props.onContentProcessDidTerminate?.())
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

  it('with picture in picture open the window keeps its camera and the page opens its own', () => {
    prepare()
    const page = readyPage()
    open(7)
    answer(page)
    say(page, { type: 'pipmode', mode: 'picture-in-picture' })
    open(8)
    expect(asked(page).map((a) => a.deviceId)).toEqual([7])
    expect([page.gone, own().length]).toEqual([false, 1])
    expect(own()[0]?.props.injectedJavaScriptBeforeContentLoaded).toContain('"deviceId":8')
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
