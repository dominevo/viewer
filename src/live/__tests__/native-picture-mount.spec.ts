/**
 * @vitest-environment jsdom
 *
 * planning#1794 — the app's own live picture under the player page, mounted in the real player with a fake native view:
 * where it is drawn, what its words make of the player's callbacks, and what is left as it was where it is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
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
}
const native = vi.hoisted(() => ({
  isThere: true,
  props: null as object | null,
  asked: [] as string[],
  /** Whether the app held its claim on the audio each time the view was told it may sound. */
  sounded: [] as boolean[],
}))

vi.mock('../native-live-picture.js', async () => {
  const react = await import('react')
  const { audioOwners: owners } = await import('../../audio/audio-owners.js')
  const Fake = react.forwardRef((props: { muted: boolean }, ref: React.Ref<object>) => {
    native.props = props
    react.useLayoutEffect(() => {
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
  return { nativeLivePicture: () => (native.isThere ? Fake : null) }
})

const seen = (): FakeProps | null => native.props as FakeProps | null
const view = (): FakeProps => {
  const props = seen()
  if (props === null) throw new Error('no native view')
  return props
}
const says = (state: object): void => act(() => view().onPictureState({ nativeEvent: state }))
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
  native.props = null
  native.asked = []
  native.sounded = []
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
    expect(audioOwners.isBusy()).toBe(false)
    mounted.set({ muted: false })
    await waitFor(() => expect(view().muted).toBe(false))
    expect(native.sounded).toEqual([true])
    expect(audioOwners.isBusy()).toBe(true)
    mounted.set({ muted: true })
    expect(view().muted).toBe(true)
    await waitFor(() => expect(audioOwners.isBusy()).toBe(false))
  })

  it('is not heard while the page draws', async () => {
    await mount({ muted: false })
    await waitFor(() => expect(view().muted).toBe(false))
    page(want({ by: 'page', muted: true }))
    expect(view().muted).toBe(true)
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
