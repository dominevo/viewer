/**
 * @vitest-environment jsdom
 *
 * planning#1368: what both real hosts of a wall tell the page about the hub's media connection, and what they answer.
 * With WebRTC chosen: nothing at all.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { forgetLivePlane, learnLivePlane, type LivePlane } from '../../connection/live-plane/live-plane.js'
import { log } from '../../lib/logger.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useHubWordStore } from '../../store/hub-word-store.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { GridLiveEmbed } from '../GridLiveEmbed.js'
import { GridLiveEmbed as GridLiveEmbedWeb } from '../GridLiveEmbed.web.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

/** A login that the app renews while the wall is up. */
const login = vi.hoisted((): { token: string; listeners: Set<() => void> } => ({ token: 'login-1', listeners: new Set() }))
vi.mock('../../app/ServerProvider.js', async (original) => {
  const real = await original<typeof import('../../app/ServerProvider.js')>()
  const react = await import('react')
  const subscribe = (cb: () => void): (() => void) => {
    login.listeners.add(cb)
    return () => void login.listeners.delete(cb)
  }
  return { ...real, useServer: () => ({ ...real.useServer(), token: react.useSyncExternalStore(subscribe, () => login.token) }) }
})
const renews = (token: string): void =>
  act(() => {
    login.token = token
    login.listeners.forEach((cb) => cb())
  })

interface Surface {
  readonly injectedJavaScriptBeforeContentLoaded?: string
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
  readonly source?: { readonly uri: string }
  readonly onShouldStartLoadWithRequest?: (request: { url: string }) => boolean
}
const view = vi.hoisted((): { props: Surface; scripts: string[]; opened: number; closed: number } => ({
  props: {}, scripts: [], opened: 0, closed: 0,
}))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: Surface, ref: React.Ref<object>) => {
    view.props = props
    react.useEffect(() => {
      view.opened += 1
      return () => void (view.closed += 1)
    }, [])
    react.useImperativeHandle(ref, () => ({
      injectJavaScript: (script: string) => void view.scripts.push(script),
      reload: () => undefined,
    }))
    return null
  })
  return { WebView, default: WebView }
})

const TICKET = 'the-secret-ticket'
const OFFER = 'the-secret-offer'
const ANSWER = 'the-secret-answer'
const ASK_TICKET = { type: 'ticketRequest', requestId: 'p-1', reason: 'open' }
const ASK_CHANNEL = { type: 'channelRequest', requestId: 'c-1', ticket: TICKET, offer: OFFER }

let posted: unknown[] = []
const frame = (): HTMLIFrameElement => {
  const found = document.querySelector('iframe')
  if (found === null) throw new Error('no page')
  return found
}
const at = (value: unknown, name: string): unknown => Reflect.get(Object(value), name)

type Props = React.ComponentProps<typeof GridLiveEmbed>
interface Host {
  readonly name: string
  readonly element: (props: Props) => React.ReactElement
  readonly say: (message: object) => Promise<void>
  readonly config: () => Promise<unknown>
  /** What the page was told, by the name of the answer. */
  readonly given: (name: string) => unknown[]
}

const app: Host = {
  name: 'app',
  element: (props) => React.createElement(GridLiveEmbed, props),
  say: (message) => act(async () => view.props.onMessage?.({ nativeEvent: { data: JSON.stringify(message) } })),
  config: async () => {
    const found = /window\.__DOMINEVO_GRID__ = (\{.*\}); true;/s.exec(view.props.injectedJavaScriptBeforeContentLoaded ?? '')
    return JSON.parse(found?.[1] ?? 'null')
  },
  given: (name) =>
    view.scripts.flatMap((script) => {
      const found = new RegExp(`${name}\\((\\{.*\\})\\); true;$`).exec(script)
      return found === null ? [] : [JSON.parse(found[1] ?? '')]
    }),
}
const browser: Host = {
  name: 'browser',
  element: (props) => React.createElement(GridLiveEmbedWeb, props),
  say: (data) =>
    act(async () => {
      const { contentWindow: source, src } = frame()
      const { origin } = new URL(src, window.location.href)
      window.dispatchEvent(new MessageEvent('message', { data, source, origin }))
    }),
  config: async () => {
    await browser.say({ type: 'embed-ready', mode: 'grid' })
    return at(posted.findLast((m) => at(m, 'type') === 'embed-config'), 'config')
  },
  given: (name) =>
    posted.flatMap((m) => (at(at(m, 'command'), 'kind') === name ? [at(at(m, 'command'), 'value')] : [])),
}

const choose = (liveProtocol: 'webrtc' | 'hub'): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

const HUB = {
  'auth.mintSocketTicket': () => ({ ticket: TICKET }),
}

const WALL: Props = { devices: [7, 8], quality: 'low', layout: 'auto', showName: true, audioOnIds: [], pausedIds: [] }

function mount(host: Host): void {
  mountScreen(host.element(WALL), { hub: HUB })
  if (host === browser) {
    const page = frame().contentWindow
    if (page !== null) vi.spyOn(page, 'postMessage').mockImplementation((m: unknown) => void posted.push(m))
  }
}

async function choosesHub(): Promise<void> {
  choose('hub')
  learnLivePlane(async () => 'offered')
  await act(async () => undefined)
}

beforeEach(() => {
  posted = []
  view.scripts = []
  view.opened = 0
  view.closed = 0
})
afterEach(async () => {
  cleanup()
  choose('webrtc')
  forgetLivePlane()
  useHubWordStore.setState({ serverId: null, features: null })
  // Every wall here is of one hub: what one case kept would be read by the next.
  await AsyncStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each([app, browser])('the $name host of a wall', (host) => {
  const openLines = (): unknown[] => {
    const { calls } = vi.mocked(log.info).mock
    return calls.filter(([scope]) => scope === 'live:open').map(([, , data]) => data)
  }

  it('says nothing of it, answers nothing and measures nothing when WebRTC is chosen', async () => {
    vi.spyOn(log, 'info')
    learnLivePlane(async () => 'offered')
    mount(host)
    expect(Object.keys(Object(await host.config())).filter((key) => key.startsWith('media'))).toEqual([])
    await host.say(ASK_TICKET)
    await host.say(ASK_CHANNEL)
    await host.say({ type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 1 })
    cleanup()
    expect(hubCalls().filter(({ path }) => path === 'auth.mintSocketTicket')).toEqual([])
    expect([...host.given('ticketAnswer'), ...host.given('channelAnswer')]).toEqual([])
    expect(openLines()).toEqual([])
  })

  it.each<['webrtc' | 'hub', 'webrtc' | 'hub']>([['webrtc', 'hub'], ['hub', 'webrtc']])(
    'closes the page with its streams and microphone, and opens another, when the protocol changes from %s to %s',
    async (from, to) => {
      choose(from)
      mount(host)
      const frameBefore = document.querySelector('iframe')
      const before = { opened: view.opened, closed: view.closed }
      await act(async () => choose(to))
      if (host === app) {
        expect({ opened: view.opened - before.opened, closed: view.closed - before.closed }).toEqual({ opened: 1, closed: 1 })
      } else {
        expect(frameBefore?.isConnected).toBe(false)
        expect(document.querySelectorAll('iframe')).toHaveLength(1)
        const page = frame().contentWindow
        if (page !== null) vi.spyOn(page, 'postMessage').mockImplementation((m: unknown) => void posted.push(m))
      }
      expect(Object.hasOwn(Object(await host.config()), 'media')).toBe(to === 'hub')
    },
  )

  it('offers it when it is chosen, with the words for a tile without a picture', async () => {
    mount(host)
    const off = await host.config()
    cleanup()
    await choosesHub()
    mount(host)
    const on = await host.config()
    expect(on).toEqual({ ...Object(off), media: true, mediaChannel: true, mediaWords: expect.any(Object) })
    expect(at(at(on, 'mediaWords'), 'busy')).toBe('The hub is busy. Trying again shortly.')
    expect(at(at(on, 'mediaWords'), 'talk-busy')).toBe('Someone else is talking')
  })

  it('gives the page a login that was renewed, with which it asks for a talk; never the one it was loaded with', async () => {
    const tokens = (): unknown[] =>
      host === browser
        ? host.given('setToken')
        : view.scripts.flatMap((script) => /setToken\("(.*)"\); true;$/.exec(script)?.[1] ?? [])
    renews('login-1')
    mount(host)
    renews('login-2')
    expect(tokens()).toEqual([])
    cleanup()
    await choosesHub()
    mount(host)
    expect(tokens()).toEqual([])
    renews('login-3')
    expect(tokens()).toEqual(['login-3'])
  })

  it('keeps what the hub says that it can do, and tells the next page', async () => {
    await choosesHub()
    mount(host)
    expect(Object.keys(Object(await host.config()))).not.toContain('hubFeatures')
    await host.say({ type: 'hubWord', features: ['auto'] })
    cleanup()
    mount(host)
    expect(at(await host.config(), 'hubFeatures')).toEqual(['auto'])
    expect(at(at(await host.config(), 'mediaWords'), 'link-slow')).toBe('Slow link: smaller picture')
  })

  it('gives the page its ticket, answers its call, and logs neither', async () => {
    const lines = [vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'debug')]
    await choosesHub()
    mount(host)
    await host.say(ASK_TICKET)
    await waitFor(() => expect(host.given('ticketAnswer')).toEqual([{ requestId: 'p-1', ticket: TICKET }]))
    await host.say(ASK_CHANNEL)
    await waitFor(() => expect(host.given('channelAnswer')).toEqual([expect.objectContaining({ requestId: 'c-1' })]))
    const written = JSON.stringify(lines.flatMap((spy) => spy.mock.calls))
    for (const secret of [TICKET, OFFER, ANSWER]) expect(written).not.toContain(secret)
  })

  it('writes a line for each tile that opened, and for one the viewer did not wait for', async () => {
    vi.spyOn(log, 'info')
    await choosesHub()
    mount(host)
    for (const deviceId of [7, 8]) await host.say({ type: 'liveOpen', step: 'ready', deviceId, pageMs: 1 })
    await host.say({ type: 'liveOpen', step: 'transport', transport: 'media', deviceId: 7, pageMs: 2 })
    await host.say({ type: 'liveOpen', step: 'drawn', signal: 'frame', served: 'low', deviceId: 7, pageMs: 9 })
    expect(openLines()).toMatchObject([{ deviceId: 7, outcome: 'playing', transport: 'media', place: 'wall', tiles: 2 }])
    act(() => emitAppState('background'))
    expect(openLines()).toMatchObject([{}, { deviceId: 8, outcome: 'backgrounded', place: 'wall' }])
  })

  it.each<LivePlane>(['unknown', 'off', 'missing'])('opens at once on the protocol that was chosen, also where the hub says: %s', async (plane) => {
    choose('hub')
    learnLivePlane(async () => plane)
    mount(host)
    expect(await host.config()).toMatchObject({ media: true, mediaChannel: true })
  })

  it('has no page before the protocol of this device is read', () => {
    view.props = {}
    useDeviceSettingsStore.setState({ isReading: true })
    mountScreen(host.element(WALL), { hub: HUB })
    const hasPage = (): boolean =>
      host === browser ? document.querySelector('iframe') !== null : view.props.onMessage !== undefined
    expect(hasPage()).toBe(false)
    act(() => useDeviceSettingsStore.setState({ isReading: false }))
    expect(hasPage()).toBe(true)
  })
})

describe('the web view of the app\'s wall', () => {
  it('stays on its page with the hub protocol chosen, and is left as it comes with WebRTC', () => {
    choose('webrtc')
    mount(app)
    expect(view.props.onShouldStartLoadWithRequest).toBeUndefined()

    act(() => choose('hub'))
    const asks = (url: string): boolean | undefined => view.props.onShouldStartLoadWithRequest?.({ url })
    expect(asks(view.props.source?.uri ?? '')).toBe(true)
    expect(asks('https://elsewhere.example.test/')).toBe(false)
  })
})
