/**
 * @vitest-environment jsdom
 *
 * planning#1794 — the app's own live picture under the player page, mounted in the real player with a fake native view:
 * where it is drawn, what its words make of the player's callbacks, and what is left as it was where it is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import i18n from '../../app/i18n.js'
import { audioOwners } from '../../audio/audio-owners.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { mountScreen } from '../../testing/mount.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import {
  bootedWebViewConfigs,
  emitWebViewMessage,
  emitWebViewTermination,
  injectedWebViewScripts,
  webViewBootProps,
} from '../../testing/webview-control.js'
import { log } from '../../lib/logger.js'
import { FAST_FIRST_DELAY_MS } from '../host-retry-schedule.js'
import { PAGE_WANT_MS } from '../native-picture-controller.js'
import { readyView } from '../ready-view/ready-view.js'
import type { LiveViewHandle, LiveViewProps } from '../live-view-types.js'
import { LiveViewWebView } from '../LiveViewWebView.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

interface FakeProps {
  readonly source: { readonly camera: number; readonly intent?: string } | null
  readonly muted: boolean
  readonly quality: string
  readonly onPictureState: (event: { nativeEvent: object }) => void
  readonly onPictureQuality: (event: { nativeEvent: object }) => void
  readonly onPictureHeard: (event: { nativeEvent: object }) => void
  readonly onTicketNeeded: (event: { nativeEvent: { id: number } }) => void
  readonly onChannelOfferNeeded: (event: { nativeEvent: { id: number; offer: string } }) => void
}
const native = vi.hoisted(() => ({
  isThere: true,
  hasSound: true,
  props: null as object | null,
  asked: [] as string[],
  /** Whether the app held its claim on the audio each time the view was told it may sound. */
  sounded: [] as boolean[],
  /** What was asked of the phone's audio session, and when the view was told it may sound or may not. */
  session: [] as string[],
  isHubCopy: false,
  handed: [] as string[],
  refusal: null as string | null,
}))

vi.mock('../../audio/live-sound-session.js', () => ({
  liveSoundSession: {
    hold: () => {
      native.session.push('asked')
      const ready = Promise.resolve().then(() => {
        native.session.push('answered')
        return 'taken'
      })
      return { ready, release: () => void native.session.push('back') }
    },
  },
}))

vi.mock('../native-picture-access.js', () => {
  const hand = (what: string): Promise<string | null> => {
    native.handed.push(what)
    return Promise.resolve(native.refusal)
  }
  return {
    handPictureTicket: (id: number, reason: string) => hand(`ticket:${id}:${reason}`),
    handPictureChannel: (id: number, _offer: string, reason: string) => hand(`channel:${id}:${reason}`),
  }
})

vi.mock('../use-native-embed-source.js', async (original) => {
  const real: typeof import('../use-native-embed-source.js') = await original()
  return {
    ...real,
    useNativeEmbedSource: (...args: Parameters<typeof real.useNativeEmbedSource>) => {
      const source = real.useNativeEmbedSource(...args)
      return native.isHubCopy ? { ...source, isHubCopy: true } : source
    },
  }
})

vi.mock('../native-live-picture.js', async () => {
  const react = await import('react')
  const { audioOwners: owners } = await import('../../audio/audio-owners.js')
  const Fake = react.forwardRef((props: { muted: boolean }, ref: React.Ref<object>) => {
    native.props = props
    react.useLayoutEffect(() => {
      native.session.push(props.muted ? 'muted' : 'heard')
      if (!props.muted) native.sounded.push(owners.isBusy())
    }, [props.muted])
    react.useEffect(() => () => void (native.props = null), [])
    react.useImperativeHandle(ref, () => ({
      reopen: async (intent: string) => void native.asked.push(`reopen:${intent}`),
      startPictureInPicture: async () => void native.asked.push('pip:start'),
      stopPictureInPicture: async () => undefined,
      pictureInPictureRestored: async () => undefined,
      handTicket: async () => undefined,
      handChannelAnswer: async () => undefined,
      stop: async () => undefined,
    }))
    return null
  })
  return { nativeLivePicture: () => (native.isThere ? Fake : null), nativePlaysSound: () => native.isThere && native.hasSound }
})

const seen = (): FakeProps | null => native.props as FakeProps | null
const view = (): FakeProps => {
  const props = seen()
  if (props === null) throw new Error('no native view')
  return props
}
const says = (state: object, camera = view().source?.camera): void =>
  act(() => view().onPictureState({ nativeEvent: { camera, ...state } }))
/** The hub has opened the stream: what it serves is the first word of it. */
const opened = (camera = view().source?.camera): void =>
  act(() => view().onPictureQuality({ nativeEvent: { camera, served: 'high', codecPath: 'as-is', reduced: null, profiles: ['high'], autoStep: null } }))
const page = (message: object): void => act(() => emitWebViewMessage(message))
const want = (more: object = {}): object => ({
  type: 'picture.want', by: 'host', deviceId: 101, intent: 'play', quality: 'auto', muted: false, seq: 1, ...more,
})
const config = (): string => bootedWebViewConfigs().at(-1) ?? ''

const choose = (liveProtocol: 'hub' | 'webrtc'): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

interface Mounted {
  readonly states: string[]
  readonly handle: React.RefObject<LiveViewHandle | null>
  set(props: Partial<LiveViewProps>): void
  unmount(): void
}

async function mount(first: Partial<LiveViewProps> = {}): Promise<Mounted> {
  const states: string[] = []
  const handle = React.createRef<LiveViewHandle>()
  let set: (next: Partial<LiveViewProps>) => void = () => undefined
  function Host(): React.ReactElement {
    const [props, setProps] = React.useState<Partial<LiveViewProps>>(first)
    set = (next) => setProps((now) => ({ ...now, ...next }))
    return React.createElement(LiveViewWebView, {
      deviceId: 101,
      muted: true,
      ref: handle,
      onPlayerState: (status) => void states.push(status.state),
      ...props,
    })
  }
  const screen = mountScreen(React.createElement(Host))
  await waitFor(() => expect(config()).not.toBe(''))
  return { states, handle, set: (next) => act(() => set(next)), unmount: screen.unmount }
}

beforeEach(() => {
  resetStubConnection()
  choose('hub')
  native.isThere = true
  native.hasSound = true
  native.props = null
  native.asked = []
  native.sounded = []
  native.session = []
  native.isHubCopy = false
  native.handed = []
  native.refusal = null
})
afterEach(() => {
  cleanup()
  choose('webrtc')
})

describe('where the app draws the picture', () => {
  it('opens at once, wakes as a person’s opening does, and tells the page', async () => {
    await mount()
    expect(view().source).toMatchObject({ camera: 101, intent: 'play' })
    expect(view().muted).toBe(true)
    expect(config()).toContain('"picture":"host"')
  })

  it.each([
    ['a binary without the module', () => void (native.isThere = false), {}],
    ['the other protocol', () => choose('webrtc'), {}],
    ['a tile', () => undefined, { isTile: true }],
  ])('is as before with %s', async (_name, arrange, props) => {
    arrange()
    await mount(props)
    expect(seen()).toBeNull()
    expect(config()).not.toContain('"picture"')
  })

  it('does not borrow the ready page', async () => {
    const isFree = vi.spyOn(readyView, 'isFree')
    const other = vi.spyOn(readyView, 'otherPlayer')
    await mount({ readyView: { settled: true, placed: true, onBorrowed: () => undefined } })
    expect(isFree).not.toHaveBeenCalled()
    expect(other).toHaveBeenCalled()
  })

  it('is not opened for a link to a moment, and opens when the page goes live', async () => {
    await mount({ initialSeekMs: 1_000 })
    expect(view().source).toBeNull()
    page(want({ intent: 'glance' }))
    expect(view().source).toMatchObject({ camera: 101, intent: 'glance' })
  })
})

describe('the player’s state', () => {
  it('is the view’s word while it draws, once each, and the page’s only while the page draws', async () => {
    const mounted = await mount()
    mounted.states.length = 0
    says({ state: 'loading' })
    says({ state: 'playing' })
    page({ type: 'state', state: 'playing', deviceId: 101 })
    page({ type: 'state', state: 'error', message: 'no live picture here', deviceId: 101 })
    expect(mounted.states).toEqual(['connecting', 'playing'])
    page(want({ by: 'page', muted: true }))
    page({ type: 'state', state: 'connecting', deviceId: 101 })
    expect(mounted.states.at(-1)).toBe('connecting')
  })

  it('reaches a page that comes later, with the number of its want', async () => {
    await mount()
    says({ state: 'playing' })
    page(want({ seq: 3 }))
    const last = injectedWebViewScripts().filter((script) => script.includes('picture.state')).at(-1)
    expect(last).toContain('"of":3')
  })
})

describe('the sound', () => {
  it('is claimed before the view may sound, and let go after it is muted', async () => {
    const mounted = await mount({ muted: true })
    opened()
    expect(audioOwners.isBusy()).toBe(false)
    mounted.set({ muted: false })
    await waitFor(() => expect(view().muted).toBe(false))
    expect(native.sounded).toEqual([true])
    expect(audioOwners.isBusy()).toBe(true)
    mounted.set({ muted: true })
    expect(view().muted).toBe(true)
    await waitFor(() => expect(audioOwners.isBusy()).toBe(false))
  })

  it('leaves the phone’s session alone while muted, and has it before the view may sound and until after', async () => {
    const mounted = await mount({ muted: true })
    opened()
    says({ state: 'playing' })
    expect(native.session).toEqual(['muted'])
    mounted.set({ muted: false })
    await waitFor(() => expect(view().muted).toBe(false))
    mounted.set({ muted: true })
    expect(native.session).toEqual(['muted', 'asked', 'answered', 'heard', 'muted', 'back'])
  })

  /** planning#1368 — the binaries whose sound renderer gets its frames too late. */
  it('is not asked of a binary that cannot play it: the page is told nothing of it, and the session is left alone', async () => {
    native.hasSound = false
    await mount({ muted: false })
    opened()
    says({ state: 'playing' })
    await act(async () => undefined)
    expect(config()).toContain('"picture":"host"')
    expect(config()).not.toContain('pictureSound')
    expect(view().muted).toBe(true)
    expect(native.session).toEqual(['muted'])
  })

  it('is written to the log when the view says that the camera is heard', async () => {
    const info = vi.spyOn(log, 'info')
    await mount({ muted: false })
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    act(() => view().onPictureHeard({ nativeEvent: { camera: 101, word: 'heard', afterMs: 480, frames: 9, late: 0, lateByMs: 0 } }))
    expect(info).toHaveBeenCalledWith('live:sound', expect.any(String), expect.objectContaining({ tags: { deviceId: 101 }, afterMs: 480 }))
    info.mockRestore()
  })

  it('is told to the page where the binary plays it', async () => {
    await mount({ muted: true })
    expect(config()).toContain('"pictureSound":"host"')
  })

  it('keeps the session over another camera in the same player', async () => {
    const mounted = await mount({ muted: false })
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    mounted.set({ deviceId: 102 })
    await waitFor(() => expect(view().source?.camera).toBe(102))
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    expect(native.session.filter((word) => word === 'asked')).toHaveLength(1)
  })

  it('gives the session back when the player goes', async () => {
    const mounted = await mount({ muted: false })
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    mounted.unmount()
    expect(native.session.at(-1)).toBe('back')
  })

  it('is not heard while the page draws', async () => {
    await mount({ muted: false })
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    page(want({ by: 'page', muted: true }))
    expect(view().muted).toBe(true)
  })

  it('is asked of an open stream only: before the hub answers, and while it is dialled again, an unmute is lost', async () => {
    await mount({ muted: false })
    await waitFor(() => expect(native.session).toContain('answered'))
    says({ state: 'loading' })
    expect(view().muted).toBe(true)
    opened()
    await waitFor(() => expect(view().muted).toBe(false))
    says({ state: 'reconnecting' })
    expect(view().muted).toBe(true)
    opened()
    expect(view().muted).toBe(false)
  })
})

describe('the camera, the quality and the buttons', () => {
  it('changes the camera in place, as a person’s choice', async () => {
    const mounted = await mount()
    says({ state: 'playing' })
    mounted.set({ deviceId: 102 })
    expect(view().source).toMatchObject({ camera: 102, intent: 'play' })
  })

  it('takes the quality of the view', async () => {
    await mount({ target: { kind: 'profile', profile: 'low' } })
    expect(view().quality).toBe('low')
  })

  it('asks the view again on "Try again", without a new page', async () => {
    const mounted = await mount()
    says({ state: 'ended', reason: 'late' })
    const booted = bootedWebViewConfigs().length
    act(() => mounted.handle.current?.retry())
    expect(native.asked).toEqual(['reopen:play'])
    expect(bootedWebViewConfigs()).toHaveLength(booted)
  })

  it('asks the view for the system’s window', async () => {
    const mounted = await mount()
    void mounted.handle.current?.startPip()
    expect(native.asked).toEqual(['pip:start'])
  })
})

describe('the background', () => {
  it('ends the source, and asks again without waking back in front', async () => {
    const mounted = await mount()
    says({ state: 'playing' })
    act(() => emitAppState('background'))
    expect(view().source).toBeNull()
    expect(mounted.states.at(-1)).toBe('connecting')
    act(() => emitAppState('active'))
    expect(view().source).toMatchObject({ camera: 101, intent: 'glance' })
  })
})

describe('a picture that ended', () => {
  const end = (reason: string): void => says({ state: 'ended', reason })

  it('is asked for again by itself, of the view and without a new page, where the reason can pass', async () => {
    await mount()
    const booted = bootedWebViewConfigs().length
    end('restarting')
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, FAST_FIRST_DELAY_MS + 100))))
    expect(native.asked).toEqual(['reopen:glance'])
    expect(bootedWebViewConfigs()).toHaveLength(booted)
  })

  it('is left to the person where nothing changes by waiting', async () => {
    await mount()
    end('switched-off')
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, FAST_FIRST_DELAY_MS + 100))))
    expect(native.asked).toEqual([])
  })
})

describe('a page that does not speak of the picture', () => {
  const ready = (): void => page({ type: 'liveOpen', step: 'ready', deviceId: 101, pageMs: 10 })
  const pause = (ms: number): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

  it('plays alone: the view is let go, and what the page already said is the state', async () => {
    const mounted = await mount()
    ready()
    page({ type: 'state', state: 'playing', deviceId: 101 })
    expect(mounted.states.at(-1)).toBe('connecting')
    await pause(PAGE_WANT_MS + 100)
    expect(view().source).toBeNull()
    expect(mounted.states.at(-1)).toBe('playing')
  }, 20_000)

  it('is the hub’s copy: no word of the app’s picture in its configuration, and no view', async () => {
    native.isHubCopy = true
    await mount()
    expect(view().source).toBeNull()
    expect(config()).not.toContain('"picture"')
    page({ type: 'state', state: 'playing', deviceId: 101 })
  })
})

describe('the hand-over of tickets and answers', () => {
  const ticket = (id: number): void => act(() => view().onTicketNeeded({ nativeEvent: { id } }))

  it('asks the first dial of a source as an opening, and a later one as after a loss', async () => {
    await mount()
    ticket(1)
    ticket(2)
    act(() => view().onChannelOfferNeeded({ nativeEvent: { id: 3, offer: 'o' } }))
    expect(native.handed).toEqual(['ticket:1:open', 'ticket:2:reconnect', 'channel:3:reconnect'])
  })

  it('gives the hub’s refusal as the reason the view then ends for', async () => {
    const reasons: (string | undefined)[] = []
    await mount({ onPlayerState: (status) => void reasons.push(status.reason) })
    native.refusal = 'switched-off'
    await act(async () => ticket(1))
    says({ state: 'ended', reason: 'connection-lost' })
    expect(reasons.at(-1)).toContain(i18n.t('v2.live.trouble.switchedOff'))
  })

  it('counts afresh for another camera, and for the source that comes back', async () => {
    const mounted = await mount()
    ticket(1)
    mounted.set({ deviceId: 102 })
    ticket(2)
    act(() => emitAppState('background'))
    act(() => emitAppState('active'))
    ticket(3)
    expect(native.handed).toEqual(['ticket:1:open', 'ticket:2:open', 'ticket:3:open'])
  })
})

describe('the script the page booted with', () => {
  /** A new one makes the web view reset its bridge, and what the page says meanwhile is lost: its ticket question. */
  const newScripts = (before: number): readonly string[] => webViewBootProps().slice(before)

  it('is the same while the page lives under the app’s picture, whatever the screen changes', async () => {
    const screen = await mount()
    const before = webViewBootProps().length
    screen.set({ muted: false })
    screen.set({ target: { kind: 'profile', profile: 'low' } })
    expect(newScripts(before)).toEqual([])
  })

  it('follows the screen where the app draws nothing, as it did', async () => {
    choose('webrtc')
    const screen = await mount()
    const before = webViewBootProps().length
    screen.set({ muted: false })
    expect(newScripts(before)).toHaveLength(1)
  })

  it('is the current one for a page loaded again', async () => {
    const screen = await mount()
    screen.set({ muted: false })
    const before = webViewBootProps().length
    act(() => emitWebViewTermination())
    expect(newScripts(before)).toHaveLength(1)
    expect(newScripts(before)[0]).toContain('"muted":false')
  })
})

describe('a new web view while the page draws a recording', () => {
  it('does not bring the app’s live picture under the rebuild', async () => {
    await mount()
    page(want({ by: 'page', muted: true }))
    page({ type: 'picture.pageShows', deviceId: 101 })
    expect(seen()?.source ?? null).toBeNull()
    act(() => emitWebViewTermination())
    expect(seen()?.source ?? null).toBeNull()
    page(want({ intent: 'glance', seq: 1 }))
    expect(view().source).toMatchObject({ camera: 101, intent: 'glance' })
  })
})
