/**
 * @vitest-environment jsdom
 *
 * planning#1368: what both real hosts tell a page about the media connection. With WebRTC chosen: nothing at all.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { SnapshotOverviewProvider } from '../../data/SnapshotOverviewProvider.js'
import { log } from '../../lib/logger.js'
import { type LiveProtocol, useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useHubWordStore } from '../../store/hub-word-store.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { FAST_FIRST_DELAY_MS } from '../host-retry-schedule.js'
import { forgetLivePlane, learnLivePlane, LIVE_PLANE_WAIT_MS, type LivePlane } from '../../connection/live-plane/live-plane.js'
import { LiveView as LiveViewWeb } from '../LiveView.web.js'
import { LiveView as LiveViewApp } from '../LiveView.js'
import type { LiveViewHandle, LiveViewProps, PlayerStatus } from '../live-view-types.js'
import type { WebrtcTarget } from '../signaling-types.js'
import { emitAppState } from '../../testing/app-state-control.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

vi.mock('../../components/camera/StreamPoster.js', async () => {
  const react = await import('react')
  return { StreamPoster: () => react.createElement('i', { 'data-poster': true }) }
})
const hasPoster = (): boolean => document.querySelector('[data-poster]') !== null

interface Net {
  readonly type: string
  readonly isConnected: boolean
}
const network = vi.hoisted((): { tell: (net: Net) => void } => ({ tell: () => undefined }))
vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: (listener: (net: Net) => void) => {
      network.tell = listener
      return () => undefined
    },
  },
}))

interface Surface {
  readonly injectedJavaScriptBeforeContentLoaded?: string
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
}
const view = vi.hoisted((): { props: Surface; scripts: string[]; reloads: number } => ({ props: {}, scripts: [], reloads: 0 }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: Surface, ref: React.Ref<object>) => {
    view.props = props
    react.useImperativeHandle(ref, () => ({
      injectJavaScript: (script: string) => void view.scripts.push(script),
      reload: () => void (view.reloads += 1),
      stopLoading: () => undefined,
    }))
    return null
  })
  return { WebView, default: WebView }
})

/** `connecting` without a word for longer than the host waits. */
const STUCK_MS = 26_000
const TICKET = 'the-secret-ticket'
const ASK_CHANNEL = { type: 'channelRequest', requestId: 'c-1', ticket: TICKET, offer: 'the-secret-offer' }
const ASK = { type: 'ticketRequest', requestId: 'p-1', reason: 'open' }

let posted: unknown[] = []
function frame(): Window {
  const found = document.querySelector('iframe')?.contentWindow
  if (found == null) throw new Error('no page')
  return found
}

const hearFrame = (): void => void vi.spyOn(frame(), 'postMessage').mockImplementation((m: unknown) => void posted.push(m))

interface Host {
  readonly name: string
  readonly element: (props: LiveViewProps & React.RefAttributes<LiveViewHandle>) => React.ReactElement
  /** There is a page. */
  readonly hasPage: () => boolean
  readonly say: (message: object) => Promise<void>
  /** What the page is loaded with. */
  readonly config: () => Promise<unknown>
  /** Every ticket answer the page got. */
  readonly ticketAnswers: () => unknown[]
  /** Every data channel answer the page got. */
  readonly channelAnswers: () => unknown[]
  /** Every quality the page was told. */
  readonly targets: () => unknown[]
  /** Every mute the page was told. */
  readonly mutes: () => unknown[]
}

const HOSTS: readonly Host[] = [
  {
    name: 'app',
    element: (props) => React.createElement(LiveViewApp, props),
    hasPage: () => view.props.onMessage !== undefined,
    say: (message) => act(async () => view.props.onMessage?.({ nativeEvent: { data: JSON.stringify(message) } })),
    config: async () => {
      const script = view.props.injectedJavaScriptBeforeContentLoaded ?? ''
      return JSON.parse(script.slice(script.indexOf('{'), script.lastIndexOf('}') + 1))
    },
    ticketAnswers: () =>
      view.scripts.flatMap((script) => {
        const found = /ticketAnswer\((\{.*\})\); true;$/.exec(script)
        return found === null ? [] : [JSON.parse(found[1] ?? '')]
      }),
    channelAnswers: () =>
      view.scripts.flatMap((script) => {
        const found = /channelAnswer\((\{.*\})\); true;$/.exec(script)
        return found === null ? [] : [JSON.parse(found[1] ?? '')]
      }),
    targets: () =>
      view.scripts.flatMap((script) => {
        const found = /\.setTarget\((\{.*\})\); true;$/.exec(script)
        return found === null ? [] : [JSON.parse(found[1] ?? '')]
      }),
    mutes: () =>
      view.scripts.flatMap((script) => {
        const found = /\.setMuted\((true|false)\)/.exec(script)
        return found === null ? [] : [found[1] === 'true']
      }),
  },
  {
    name: 'browser',
    element: (props) => React.createElement(LiveViewWeb, props),
    hasPage: () => document.querySelector('iframe') !== null,
    say: (data) =>
      act(async () => {
        const source = frame()
        const origin = new URL(document.querySelector('iframe')?.src ?? '', window.location.href).origin
        window.dispatchEvent(new MessageEvent('message', { data, source, origin }))
      }),
    config: async () => {
      // A frame that was loaded again is another window.
      hearFrame()
      await HOSTS[1]?.say({ type: 'embed-ready', mode: 'player' })
      const reply = posted.findLast((m) => Reflect.get(Object(m), 'type') === 'embed-config')
      return Reflect.get(Object(reply), 'config')
    },
    ticketAnswers: () =>
      posted.flatMap((m) => {
        const command: unknown = Reflect.get(Object(m), 'command')
        return Reflect.get(Object(command), 'kind') === 'ticketAnswer' ? [Reflect.get(Object(command), 'value')] : []
      }),
    channelAnswers: () =>
      posted.flatMap((m) => {
        const command: unknown = Reflect.get(Object(m), 'command')
        return Reflect.get(Object(command), 'kind') === 'channelAnswer' ? [Reflect.get(Object(command), 'value')] : []
      }),
    targets: () =>
      posted.flatMap((m) => {
        const command: unknown = Reflect.get(Object(m), 'command')
        return Reflect.get(Object(command), 'kind') === 'setTarget' ? [Reflect.get(Object(command), 'value')] : []
      }),
    mutes: () =>
      posted.flatMap((m) => {
        const command: unknown = Reflect.get(Object(m), 'command')
        return Reflect.get(Object(command), 'kind') === 'setMuted' ? [Reflect.get(Object(command), 'value')] : []
      }),
  },
]

const choose = (liveProtocol: LiveProtocol): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

/** The hub says what it offers. */
async function hubSays(plane: LivePlane): Promise<void> {
  learnLivePlane(async () => plane)
  await act(async () => undefined)
}

beforeEach(() => {
  posted = []
  view.props = {}
  view.scripts = []
  view.reloads = 0
})
afterEach(async () => {
  cleanup()
  choose('webrtc')
  forgetLivePlane()
  useHubWordStore.setState({ serverId: null, features: null })
  // The screens of every case are of one hub: what one case kept would be read by the next.
  await AsyncStorage.clear()
  vi.restoreAllMocks()
})

describe.each(HOSTS)('the $name host', (host) => {
  const mount = (props: Partial<LiveViewProps & React.RefAttributes<LiveViewHandle>> = {}, hub: object = {}): void => {
    mountScreen(host.element({ deviceId: 7, ...props }), { hub: { ...hub } })
    if (host.name === 'browser' && host.hasPage()) hearFrame()
  }

  const offers = async (): Promise<boolean> => Object.hasOwn(Object(await host.config()), 'media')

  it('offers it only when it was chosen, and changes nothing else in the page’s configuration', async () => {
    mount()
    const off = await host.config()
    expect(Object.keys(Object(off))).not.toContain('media')
    cleanup()
    posted = []
    choose('hub')
    await hubSays('offered')
    mount()
    expect(await host.config()).toEqual({ ...Object(off), media: true })
  })

  it('has no page before the hub said whether it offers it, only the poster', async () => {
    choose('hub')
    mount()
    expect([host.hasPage(), hasPoster()]).toEqual([false, true])
    await hubSays('offered')
    expect(host.hasPage()).toBe(true)
    if (host.name === 'browser') hearFrame()
    expect(await offers()).toBe(true)
    // It keeps its page when the hub is forgotten after that.
    act(() => forgetLivePlane())
    expect(host.hasPage()).toBe(true)
  })

  it('waits a second at most, and stays on WebRTC then; the next view does not', async () => {
    vi.useFakeTimers()
    try {
      choose('hub')
      mount()
      await act(() => vi.advanceTimersByTimeAsync(LIVE_PLANE_WAIT_MS - 1))
      expect(host.hasPage()).toBe(false)
      await act(() => vi.advanceTimersByTimeAsync(1))
      expect(host.hasPage()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
    if (host.name === 'browser') hearFrame()
    expect(await offers()).toBe(false)
    await hubSays('offered')
    expect(await offers()).toBe(false)
    cleanup()
    posted = []
    mount()
    expect(await offers()).toBe(true)
  })

  it('leaves an open view where it is when the hub switches it off, also in a new page', async () => {
    choose('hub')
    await hubSays('offered')
    mount()
    expect(await offers()).toBe(true)
    await hubSays('off')
    expect(await offers()).toBe(true)
    cleanup()
    posted = []
    mount()
    expect(await offers()).toBe(false)
  })

  it('tells a page that it loads again by itself that nobody asked, and one a person asked for that somebody did', async () => {
    vi.useFakeTimers()
    try {
      const player = React.createRef<LiveViewHandle>()
      mount({ ref: player })
      const isUnasked = async (): Promise<boolean> => Object.hasOwn(Object(await host.config()), 'unasked')
      expect(await isUnasked()).toBe(false)
      await host.say({ type: 'state', state: 'connecting', retry: 'page', isWaking: true })
      await host.say({ type: 'state', state: 'error', message: 'boom' })
      await act(async () => vi.advanceTimersByTimeAsync(FAST_FIRST_DELAY_MS))
      expect(await isUnasked()).toBe(true)
      await host.say({ type: 'state', state: 'error', message: 'boom' })
      act(() => player.current?.retry())
      expect(await isUnasked()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  /** The page fails, and the host loads it again by itself. */
  async function isUnaskedAfter(...words: readonly object[]): Promise<boolean> {
    vi.useFakeTimers()
    try {
      mount()
      for (const word of words) await host.say(word)
      await host.say({ type: 'state', state: 'error', message: 'boom' })
      await act(async () => vi.advanceTimersByTimeAsync(FAST_FIRST_DELAY_MS))
      return Object.hasOwn(Object(await host.config()), 'unasked')
    } finally {
      vi.useRealTimers()
    }
  }
  const CONNECTED = { type: 'liveOpen', step: 'connected', deviceId: 7, pageMs: 1 }

  it.each<[string, readonly object[], boolean]>([
    ['the page only connected', [{ type: 'state', state: 'connecting', retry: 'page', deviceId: 7 }], false],
    ['the hub was waking the camera', [{ type: 'state', state: 'connecting', isWaking: true, deviceId: 7 }], true],
    ['a stream was opened', [CONNECTED], true],
    ['there was a picture', [{ type: 'state', state: 'playing' }], true],
    ['another camera was woken', [{ type: 'state', state: 'connecting', isWaking: true, deviceId: 6 }], false],
    ['another camera was opened', [{ ...CONNECTED, deviceId: 6 }], false],
  ])('the one wake of a person is spent, or not, when the page dies and %s', async (_name, words, isSpent) => {
    expect(await isUnaskedAfter(...words)).toBe(isSpent)
  })

  it('and is over when the app goes away before it was used', async () => {
    vi.useFakeTimers()
    try {
      mount()
      act(() => emitAppState('background'))
      act(() => emitAppState('active'))
      await host.say({ type: 'state', state: 'error', message: 'boom' })
      await act(async () => vi.advanceTimersByTimeAsync(FAST_FIRST_DELAY_MS))
      expect(Object.keys(Object(await host.config()))).toContain('unasked')
    } finally {
      vi.useRealTimers()
    }
  })

  it('and is over some time after the person asked, when no page ever said a word', async () => {
    vi.useFakeTimers()
    try {
      const player = React.createRef<LiveViewHandle>()
      mount({ ref: player })
      const isUnasked = async (): Promise<boolean> => Object.hasOwn(Object(await host.config()), 'unasked')
      await act(async () => vi.advanceTimersByTimeAsync(STUCK_MS))
      expect(await isUnasked()).toBe(false)
      // The page fails, and the host loads it again by itself, without a word from the hub.
      for (let loads = 0; loads < 3; loads += 1) {
        await host.say({ type: 'state', state: 'error', message: 'boom' })
        await act(async () => vi.advanceTimersByTimeAsync(STUCK_MS))
        expect(await isUnasked()).toBe(true)
      }
      act(() => player.current?.retry())
      expect(await isUnasked()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('hears nothing from a page about another camera', async () => {
    const said: PlayerStatus[] = []
    mount({ onPlayerState: (status) => said.push(status) })
    await host.say({ type: 'state', state: 'error', message: 'not-found', retry: 'page', deviceId: 6 })
    await host.say({ type: 'state', state: 'playing', deviceId: 6 })
    expect(said).toEqual([{ state: 'connecting' }])
    expect(hasPoster()).toBe(true)
    await host.say({ type: 'state', state: 'playing', deviceId: 7 })
    expect(said.at(-1)).toMatchObject({ state: 'playing' })
  })

  it('a page that never said a word opened nothing: the next one still opens for the person', async () => {
    vi.useFakeTimers()
    try {
      mount()
      const lines = vi.spyOn(log, 'warn')
      await act(async () => vi.advanceTimersByTimeAsync(STUCK_MS))
      expect(lines).toHaveBeenCalledWith('live:retry', 'stuck connecting — rebuilding the surface', expect.anything())
      expect(Object.keys(Object(await host.config()))).not.toContain('unasked')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['not-found', 'scope', 'revoked'])('takes the poster away from a person without the right (%s), until there is a picture', async (message) => {
    mount()
    expect(hasPoster()).toBe(true)
    await host.say({ type: 'state', state: 'error', message, retry: 'never' })
    expect(hasPoster()).toBe(false)
    await host.say({ type: 'state', state: 'connecting', retry: 'page' })
    expect(hasPoster()).toBe(false)
  })

  it('loads a page again without the snapshot of a camera the person may not see', async () => {
    if (host.name !== 'app') return
    const row = { deviceId: 7, url: '/addon/snapshot/link/7.jpg?sig=x', capturedAt: 1_000, expiresAt: Date.now() + 120_000 }
    mountScreen(
      React.createElement(SnapshotOverviewProvider, { deviceIds: [7], enabled: true }, host.element({ deviceId: 7 })),
      { hub: { 'snapshot.getSnapshotLinks': [row], 'snapshot.getSnapshotOverview': [] } },
    )
    const snapshot = async (): Promise<unknown> => Reflect.get(Object(await host.config()), 'snapshot')
    await waitFor(async () => expect(await snapshot()).toContain('/addon/snapshot/link/7.jpg'))
    await host.say({ type: 'state', state: 'error', message: 'not-found', retry: 'page' })
    expect(await snapshot()).toBeUndefined()
  })

  it('does not offer it where the hub said that it is switched off', async () => {
    choose('hub')
    learnLivePlane(async () => 'off')
    await act(async () => undefined)
    mount()
    expect(Object.keys(Object(await host.config()))).not.toContain('media')
  })

  it('answers each question with a new ticket of its own hub, and writes it nowhere', async () => {
    choose('hub')
    await hubSays('offered')
    const levels = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))
    mount({}, { 'auth.mintSocketTicket': { ticket: TICKET, expiresAt: 1 } })
    expect(hubCalls().filter(({ path }) => path === 'auth.mintSocketTicket')).toHaveLength(0)
    await host.say(ASK)
    await host.say({ ...ASK, requestId: 'p-2', reason: 'reconnect' })
    expect(host.ticketAnswers()).toEqual([
      { requestId: 'p-1', ticket: TICKET },
      { requestId: 'p-2', ticket: TICKET },
    ])
    expect(hubCalls().filter(({ path }) => path === 'auth.mintSocketTicket')).toHaveLength(2)
    expect(JSON.stringify(levels.flatMap((spy) => spy.mock.calls))).not.toContain(TICKET)
  })

  it('keeps what the hub says that it can do, and tells the next page', async () => {
    choose('hub')
    await hubSays('offered')
    mount()
    expect(Object.keys(Object(await host.config()))).not.toContain('hubFeatures')
    await host.say({ type: 'hubWord', features: ['auto'] })
    cleanup()
    posted = []
    mount()
    expect(await host.config()).toMatchObject({ media: true, hubFeatures: ['auto'] })
    cleanup()
    posted = []
    choose('webrtc')
    mount()
    expect(Object.keys(Object(await host.config()))).not.toContain('hubFeatures')
  })

  it('asks the page for the sound again, although it is on already', () => {
    const player = React.createRef<LiveViewHandle>()
    mount({ ref: player, muted: false })
    const before = host.mutes().length
    act(() => player.current?.unmuteAgain())
    expect(host.mutes().slice(before)).toEqual([false])
  })

  it('passes on what the page says of its picture', async () => {
    const onLiveNotes = vi.fn()
    mount({ onLiveNotes })
    await host.say({ type: 'liveNotes', deviceId: 7, quality: 'link-slow', sound: 'sound-failed' })
    expect(onLiveNotes.mock.calls).toEqual([[{ deviceId: 7, quality: 'link-slow', sound: 'sound-failed', recorded: null }]])
  })

  it('says to every page that it opens data channels', async () => {
    mount()
    expect(await host.config()).toMatchObject({ mediaChannel: true })
  })

  it('spends a ticket of the page on its offer, on its own hub, and writes none of it anywhere', async () => {
    choose('hub')
    await hubSays('offered')
    const levels = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))
    mount({}, { 'auth.openMediaChannel': { answer: 'the-secret-answer' } })
    await host.say(ASK_CHANNEL)
    expect(host.channelAnswers()).toEqual([{ requestId: 'c-1', answer: 'the-secret-answer' }])
    expect(hubCalls().filter(({ path }) => path === 'auth.openMediaChannel')).toHaveLength(1)
    expect(JSON.stringify(levels.flatMap((spy) => spy.mock.calls))).not.toContain('the-secret')
  })

  it('answers at once when the hub has no tickets to give', async () => {
    choose('hub')
    await hubSays('offered')
    mount()
    await host.say(ASK)
    expect(host.ticketAnswers()).toEqual([{ requestId: 'p-1', refused: 'failed' }])
  })

  it('says why the hub shows nothing in the viewer’s language', async () => {
    const said: PlayerStatus[] = []
    mount({ onPlayerState: (status) => said.push(status) })
    for (let n = 0; n < 6; n++) await host.say({ type: 'state', state: 'error', message: 'scope' })
    const reasons = said.flatMap(({ reason }) => (reason === undefined ? [] : [reason]))
    expect(new Set(reasons)).toEqual(new Set(['You are not allowed to see this camera.']))
  })
})

const LOW: WebrtcTarget = { kind: 'profile', profile: 'low' }
const HIGH: WebrtcTarget = { kind: 'profile', profile: 'high' }
const ADAPTIVE: WebrtcTarget = { kind: 'adaptive' }

describe.each(HOSTS)('the network changes under an open view, in the $name host', (host) => {
  type Chosen = Pick<LiveViewProps, 'deviceId' | 'target' | 'targetChoice'>
  /** Away from home, where "auto" is the lowest quality. */
  const AWAY: Chosen = { deviceId: 7, target: LOW, targetChoice: 'auto' }
  const HOME: Chosen = { ...AWAY, target: ADAPTIVE }
  let set: (chosen: Chosen) => void = () => undefined

  async function open(protocol: LiveProtocol = 'hub'): Promise<void> {
    choose(protocol)
    await hubSays('offered')
    function Screen(): React.ReactElement {
      const [chosen, setChosen] = React.useState(AWAY)
      set = setChosen
      return host.element(chosen)
    }
    mountScreen(React.createElement(Screen), { hub: {} })
    if (host.name === 'browser') hearFrame()
    view.scripts = []
  }
  const carriedBy = (transport: string): Promise<void> =>
    host.say({ type: 'liveOpen', step: 'transport', deviceId: 7, pageMs: 1, transport, fallback: null })
  const targetOf = async (): Promise<unknown> => Reflect.get(Object(await host.config()), 'target')

  it('one on the hub’s connection keeps its quality, also in a page that is loaded again', async () => {
    await open()
    await carriedBy('media')
    act(() => set(HOME))
    expect(host.targets()).toEqual([])
    expect(await targetOf()).toEqual(LOW)
  })

  it('so does one that has not said yet what carries it', async () => {
    await open()
    act(() => set(HOME))
    expect(host.targets()).toEqual([])
  })

  it('a person who chooses is heard, also when they choose the same again', async () => {
    await open()
    await carriedBy('media')
    act(() => set({ ...AWAY, target: HIGH, targetChoice: 'high:1' }))
    act(() => set({ ...AWAY, target: { ...HIGH }, targetChoice: 'high:2' }))
    act(() => set({ ...HOME, targetChoice: 'auto:3' }))
    expect(host.targets()).toEqual([HIGH, HIGH, ADAPTIVE])
  })

  it('one on WebRTC follows the network, as it always did', async () => {
    await open()
    await carriedBy('webrtc')
    act(() => set(HOME))
    expect(host.targets()).toEqual([ADAPTIVE])
    cleanup()
    posted = []
    await open('webrtc')
    act(() => set(HOME))
    expect(host.targets()).toEqual([ADAPTIVE])
  })

  it('and one that goes to WebRTC for something else takes the quality of now', async () => {
    await open()
    await carriedBy('media')
    act(() => set(HOME))
    await carriedBy('webrtc')
    expect(host.targets()).toEqual([ADAPTIVE])
  })
})

describe.each(HOSTS)('a failure on the media connection, in the $name host', (host) => {
  const said: PlayerStatus[] = []
  const player = React.createRef<LiveViewHandle>()
  const mount = (): void => {
    said.length = 0
    mountScreen(host.element({ deviceId: 7, ref: player, onPlayerState: (status) => said.push(status) }), { hub: {} })
    if (host.name === 'browser') hearFrame()
  }

  it('is left to the page, and says so with the way to the setting after a while', async () => {
    mount()
    await host.say({ type: 'state', state: 'error', message: 'frozen', retry: 'page' })
    expect(said.at(-1)).toEqual({ state: 'error', reason: 'The picture stopped. Trying again.', retry: 'page' })
    await host.say({ type: 'state', state: 'error', message: 'frozen', retry: 'page', isLong: true })
    expect(said.at(-1)).toMatchObject({ offersProtocol: true })
    expect(view.reloads).toBe(0)
  })

  it('a tap asks the page, and reloads nothing', async () => {
    mount()
    await host.say({ type: 'state', state: 'error', message: 'busy', retry: 'page' })
    act(() => player.current?.retry())
    const asked =
      host.name === 'app'
        ? view.scripts.filter((script) => script.includes('.reconnect()'))
        : posted.filter((m) => Reflect.get(Object(Reflect.get(Object(m), 'command')), 'kind') === 'reconnect')
    expect(asked).toHaveLength(1)
    expect(view.reloads).toBe(0)
  })
})

describe('in the app', () => {
  const reconnects = (): string[] => view.scripts.filter((script) => script.includes('.reconnect('))

  it('a network that comes back asks the page again, and says that no person did', async () => {
    mountScreen(React.createElement(LiveViewApp, { deviceId: 7 }), { hub: {} })
    act(() => network.tell({ type: 'wifi', isConnected: true }))
    act(() => network.tell({ type: 'cellular', isConnected: true }))
    expect(reconnects()).toHaveLength(1)
    expect(reconnects()[0]).toContain('.reconnect(true)')
  })

  it.each<[LivePlane, boolean]>([
    ['offered', true],
    ['off', false],
  ])('a camera taken by the page that is there opens as a new view does: %s', async (plane, media) => {
    choose('hub')
    await hubSays('off')
    let swap: (deviceId: number) => void = () => undefined
    function Screen(): React.ReactElement {
      const [deviceId, setDeviceId] = React.useState(7)
      swap = setDeviceId
      return React.createElement(LiveViewApp, { deviceId })
    }
    mountScreen(React.createElement(Screen), { hub: {} })
    await HOSTS[0]?.say({ type: 'state', state: 'playing', caps: ['setDevice'] })
    await hubSays(plane)
    act(() => swap(8))
    expect(view.scripts.filter((script) => script.includes('.setDevice('))).toEqual([
      expect.stringContaining(`"media":${media}`),
    ])
  })
})

describe('a camera taken in place, in the app', () => {
  it('opens with the quality for the network of now', async () => {
    choose('hub')
    await hubSays('offered')
    let swap: (props: LiveViewProps) => void = () => undefined
    function Screen(): React.ReactElement {
      const [props, setProps] = React.useState<LiveViewProps>({ deviceId: 7, target: LOW, targetChoice: 'auto' })
      swap = setProps
      return React.createElement(LiveViewApp, props)
    }
    mountScreen(React.createElement(Screen), { hub: {} })
    await HOSTS[0]?.say({ type: 'state', state: 'playing', caps: ['setDevice'], deviceId: 7 })
    act(() => swap({ deviceId: 8, target: ADAPTIVE, targetChoice: 'auto' }))
    expect(view.scripts.filter((script) => script.includes('.setDevice('))).toEqual([
      expect.stringContaining('"adaptive"'),
    ])
  })
})

describe('picture in picture in the app', () => {
  const player = React.createRef<LiveViewHandle>()
  const refused = (): string[] => view.scripts.filter((script) => script.includes('pictureInPictureRefused'))
  const ask = async (active: boolean): Promise<unknown> => {
    await hubSays('offered')
    mountScreen(React.createElement(LiveViewApp, { deviceId: 7, ref: player }), { hub: {} })
    const result = player.current?.startPip()
    await HOSTS[0]?.say({ type: 'pip', active, reason: 'unsupported' })
    return result
  }

  it('that the page could not start is told to it, so that the next try finds the other player', async () => {
    choose('hub')
    expect(await ask(false)).toBe('unavailable')
    expect(refused()).toHaveLength(1)
  })

  it('that started, or with WebRTC chosen, is not', async () => {
    choose('hub')
    expect(await ask(true)).toBe('started')
    cleanup()
    choose('webrtc')
    expect(await ask(false)).toBe('unavailable')
    expect(refused()).toHaveLength(0)
  })
})
