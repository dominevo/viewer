/**
 * @vitest-environment jsdom
 *
 * planning#1652 — ONE `live:open` line per opening, from both real hosts. The surfaces are mounted and driven by the
 * page's own messages, so a mark the host forgot to wire is a missing number here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { log } from '../../lib/logger.js'
import { noteLiveOpen, takeLiveOpen } from '../live-open-intent.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { LiveView as LiveViewWeb } from '../LiveView.web.js'
import type { LiveViewProps } from '../live-view-types.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

interface SurfaceProps {
  readonly onLoadStart?: () => void
  readonly onLoadEnd?: () => void
  readonly onHttpError?: () => void
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
}
/** The mounted WebView's props: the shared stub does not surface the document's load. */
const surface = vi.hoisted(() => ({ props: {} as object }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: object, ref: React.Ref<object>) => {
    surface.props = props
    react.useImperativeHandle(ref, () => ({ injectJavaScript: () => undefined, reload: () => undefined, stopLoading: () => undefined }))
    return null
  })
  return { WebView, default: WebView }
})
const webView = (): SurfaceProps => surface.props

const T0 = new Date(2026, 9, 14, 12, 0, 0).getTime()
const KEYS = [
  'attach', 'carrier', 'channelAnswerMs', 'channelOfferMs', 'channelOpenMs', 'clock', 'codec', 'codecPath', 'connectedMs', 'deviceId', 'drawnBy', 'drawnMs', 'failures', 'fallback',
  'hostMountedMs', 'iceLocal', 'iceProtocol', 'iceRemote', 'lastFailure', 'mediaSource', 'origin', 'outcome', 'pageLoadedMs', 'path',
  'power', 'profileRequested', 'profileServed', 'reduced', 'retries', 'shownMs', 'totalMs', 'transport', 'view', 'waitedFor',
  'warmConnection', 'warmPage',
]

let info: ReturnType<typeof vi.spyOn>
const lines = (): unknown[] =>
  info.mock.calls.filter((call: readonly unknown[]) => call[0] === 'live:open').map((call: readonly unknown[]) => call[2])
const at = (ms: number): void => {
  vi.setSystemTime(T0 + ms)
}
const tick = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

interface Host {
  readonly name: string
  readonly element: (props: LiveViewProps) => React.ReactElement
  readonly say: (message: object) => void
  readonly loadStart: () => void
  readonly loaded: () => void
  /** What a switch does here: the app keeps the page and tells it; the browser's navigation mounts another player. */
  readonly remountsOnSwitch: boolean
}

function frame(): HTMLIFrameElement {
  const el = document.querySelector('iframe')
  if (el === null) throw new Error('no iframe on screen')
  return el
}

const HOSTS: readonly Host[] = [
  {
    name: 'app',
    element: (props) => React.createElement(LiveViewWebView, props),
    say: (message) => act(() => webView().onMessage?.({ nativeEvent: { data: JSON.stringify(message) } })),
    loadStart: () => act(() => webView().onLoadStart?.()),
    loaded: () => act(() => webView().onLoadEnd?.()),
    remountsOnSwitch: false,
  },
  {
    name: 'browser',
    element: (props) => React.createElement(LiveViewWeb, props),
    say: (message) =>
      act(() => {
        const { contentWindow, src } = frame()
        window.dispatchEvent(
          new MessageEvent('message', { data: message, source: contentWindow, origin: new URL(src, window.location.href).origin }),
        )
      }),
    loadStart: () => undefined,
    loaded: () => act(() => void fireEvent.load(frame())),
    remountsOnSwitch: true,
  },
]

/** Gives the screen another camera, the way each host really gets one. */
let swap: (props: LiveViewProps) => void = () => undefined
function Switchable({ host, first }: { readonly host: Host; readonly first: LiveViewProps }): React.ReactElement {
  const [props, setProps] = React.useState(first)
  React.useEffect(() => {
    swap = setProps
  }, [])
  return React.cloneElement(host.element(props), host.remountsOnSwitch ? { key: props.deviceId } : {})
}

const report = (step: string, pageMs: number, more: object = {}, deviceId = 7): object => ({
  type: 'liveOpen',
  step,
  deviceId,
  pageMs,
  ...more,
})
const DRAWN = { signal: 'frame', served: 'mid' }
const state = (value: string, deviceId = 7): object => ({ type: 'state', state: value, deviceId })

beforeEach(() => {
  vi.useFakeTimers({ now: T0 })
  info = vi.spyOn(log, 'info')
  takeLiveOpen(7)
  takeLiveOpen(8)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each(HOSTS)('the $name host', (host) => {
  /** Press at 0, mounted at 50, page navigation at 100. */
  const open = (): void => {
    noteLiveOpen(7, 'list')
    at(50)
    mountScreen(React.createElement(Switchable, { host, first: { deviceId: 7, power: 'battery' } }))
    at(100)
    host.loadStart()
  }

  it('an ordinary opening is one line with every phase and nothing private', () => {
    open()
    at(400)
    host.say(report('ready', 300))
    at(500)
    host.loaded()
    at(900)
    host.say(state('playing'))
    host.say(report('connected', 800))
    host.say(report('path', 800, { ice: { local: 'host', remote: 'srflx', protocol: 'udp' } }))
    expect(lines()).toEqual([])
    at(1_300)
    host.say(report('drawn', 1_200, DRAWN))

    expect(lines()).toEqual([
      {
        deviceId: 7,
        outcome: 'playing',
        origin: 'list',
        clock: 'tap',
        view: 'live',
        hostMountedMs: 50,
        pageLoadedMs: 500,
        warmPage: false,
        connectedMs: 900,
        drawnMs: 1_300,
        shownMs: 1_300,
        totalMs: 1_300,
        drawnBy: 'frame',
        path: 'away',
        iceLocal: 'host',
        iceRemote: 'srflx',
        iceProtocol: 'udp',
        profileRequested: 'auto',
        profileServed: 'mid',
        power: 'battery',
        retries: 0,
        transport: 'webrtc',
        fallback: null,
        failures: 0,
        lastFailure: null,
        codec: null,
        codecPath: null,
        reduced: null,
        carrier: null,
        warmConnection: null,
        attach: null,
        waitedFor: null,
        mediaSource: null,
        channelOfferMs: null,
        channelAnswerMs: null,
        channelOpenMs: null,
      },
    ])
    expect(Object.keys(lines()[0] ?? {}).sort()).toEqual(KEYS)
  })

  it('a picture drawn under the cover is shown when the cover goes', () => {
    open()
    at(800)
    host.say(report('drawn', 700, DRAWN))
    // Nothing that comes after the picture changes what the line says of it.
    host.say(report('connected', 750))
    expect(lines()).toEqual([])
    at(950)
    host.say(state('playing'))
    expect(lines()).toMatchObject([{ outcome: 'playing', drawnMs: 800, shownMs: 950, totalMs: 800, connectedMs: null }])
    at(3_000)
    cleanup()
    expect(lines()).toHaveLength(1)
  })

  it('left while the picture was still covered, it says that nobody saw it', () => {
    open()
    at(800)
    host.say(report('drawn', 700, DRAWN))
    at(850)
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'playing', drawnMs: 800, shownMs: null, totalMs: 800 }])
  })

  it('a switch inside the player ends the first opening and measures the second', () => {
    open()
    at(1_000)
    host.say(report('ready', 900))
    at(2_000)
    noteLiveOpen(8, 'switch')
    at(2_020)
    act(() => swap({ deviceId: 8, power: 'mains' }))
    // A late word about the camera just left.
    host.say(report('drawn', 1_920, DRAWN))
    at(2_600)
    host.say(report('ready', 2_050, {}, 8))
    host.say(report('drawn', 2_500, DRAWN, 8))
    cleanup()
    expect(lines()).toMatchObject([
      { deviceId: 7, outcome: 'closed', totalMs: 2_020, power: 'battery' },
      { deviceId: 8, outcome: 'playing', origin: 'switch', clock: 'tap', hostMountedMs: 20, drawnMs: 600, power: 'mains', pageLoadedMs: null },
    ])
  })

  it('closed before the picture says how long the viewer waited', () => {
    open()
    at(3_000)
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'closed', totalMs: 3_000, drawnMs: null, connectedMs: null }])
  })

  it('a load that brought no page is no page loaded', () => {
    open()
    at(600)
    if (host.name === 'app') act(() => webView().onHttpError?.())
    host.loaded()
    cleanup()
    expect(lines()).toMatchObject([{ pageLoadedMs: null }])
  })

  it('left after an error is a failure', () => {
    open()
    host.say(state('error'))
    at(1_000)
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'failed', totalMs: 1_000 }])
  })

  it('a page rebuilt by the host is still one opening', () => {
    open()
    host.say(report('ready', 0))
    host.say(state('error'))
    tick(3_000)
    host.loadStart()
    at(6_000)
    host.say(report('ready', 200))
    host.say(report('drawn', 200, DRAWN))
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'playing', retries: 1, drawnMs: 6_000 }])
  })

  it('an older page, which never reports, still ends at `playing` and claims no drawn time', () => {
    open()
    at(800)
    host.say(state('playing'))
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'playing', drawnBy: 'state', drawnMs: null, shownMs: 800, totalMs: 800 }])
  })

  it('going to the background ends it, and coming back writes nothing more', () => {
    open()
    at(700)
    act(() => emitAppState('inactive'))
    expect(lines()).toEqual([])
    act(() => emitAppState('background'))
    at(90_000)
    act(() => emitAppState('active'))
    host.say(report('drawn', 89_000, DRAWN))
    cleanup()
    expect(lines()).toMatchObject([{ outcome: 'backgrounded', totalMs: 700 }])
  })

  it('a player nobody pressed for counts from its mount, a recorded one says so', () => {
    mountScreen(host.element({ deviceId: 7, initialSeekMs: T0 - 60_000 }))
    at(40)
    cleanup()
    expect(lines()).toMatchObject([
      { origin: 'unknown', clock: 'mount', hostMountedMs: null, power: null, view: 'recorded', totalMs: 40 },
    ])
  })
})
