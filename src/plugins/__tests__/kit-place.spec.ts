/**
 * @vitest-environment jsdom
 *
 * `useKitPlace` (host API 35, planning#1685): an app that keeps its page in its own state reopens where the person left it,
 * through the real frame and the real memory. Only the loader and the hub-facing providers are faked.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, fireEvent, renderHook, waitFor, type RenderResult } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_PLACES_STORAGE_KEY, PLACES_READ_WAIT_MS, placeMemory } from '../../apps/place-memory.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import type { PluginLoad } from '../plugin-loader.js'

const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))
const who = vi.hoisted(() => ({ token: '' }))

vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({ loadPlugin: async () => load.result }))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', sessionToken: who.token, server: { id: 'hub-1' } }),
}))

import { useKitPlace } from '../kit-place.js'
import { usePersonActs } from '../person-acts.js'
import { PluginAppFrame } from '../PluginAppFrame.js'

const KEY = scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-1')
const info = { addonId: 'addon-ccu', app: { id: 'ccu', label: { key: 'apps.ccu', fallback: 'Ccu' }, entry: { kind: 'rn-plugin', version: '1' } } } as never

/** Every state the app was drawn with, in order. */
let drawn: string[]
let failing: string | null

/** What an app does: one room open, or the list. */
function Rooms(): React.JSX.Element {
  const place = useKitPlace('room')
  const room = typeof place.value === 'string' ? place.value : null
  drawn.push(place.ready ? (room ?? 'list') : 'pending')
  if (failing !== null && room === failing) throw new Error('cannot be drawn')
  return React.createElement(
    'div',
    null,
    React.createElement('p', { 'data-testid': 'at' }, place.ready ? (room ?? 'list') : 'pending'),
    ...['kitchen', 'attic'].map((id) => React.createElement('button', { key: id, 'data-testid': `open-${id}`, onClick: () => place.set(id) })),
    React.createElement('button', { 'data-testid': 'back', onClick: () => place.set(null) }),
  )
}

type FrameProps = Partial<Pick<React.ComponentProps<typeof PluginAppFrame>, 'initialPath' | 'launchSeq' | 'visible'>>
let give: (props: FrameProps) => void = () => undefined
/** The shell: the frame it keeps mounted is given other props. */
function Shell({ first }: { readonly first: FrameProps }): React.JSX.Element {
  const [props, setProps] = React.useState(first)
  React.useEffect(() => void (give = setProps), [])
  return React.createElement(PluginAppFrame, { info, title: 'Ccu', ...props })
}
const again = (props: FrameProps = {}): void => act(() => give(props))
function open(props: FrameProps = {}, root: () => React.JSX.Element = Rooms): RenderResult {
  load.result = { status: 'ok', component: root, from: 'cache', build: '1', cost: { bytes: 1, readMs: 0, evalMs: 0 } } as unknown as PluginLoad
  return mountScreen(React.createElement(Shell, { first: props }), { hub: {} })
}
const at = async (view: RenderResult, where: string): Promise<void> => waitFor(() => expect(view.getByTestId('at').textContent).toBe(where))
const stored = async (): Promise<string> => (await AsyncStorage.getItem(KEY)) ?? ''
const onDisk = async (name: string, value: unknown, tries = 0): Promise<void> =>
  AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'person-a', places: { [`addon-ccu|ccu|${name}`]: { value, tries, at: 1 } } }))

let signIns = 0
const signIn = (user = 'person-a'): void => {
  signIns += 1
  who.token = `h.${Buffer.from(JSON.stringify({ userId: user, n: signIns })).toString('base64')}.s`
}
beforeEach(async () => {
  drawn = []
  failing = null
  await placeMemory.forget('hub-1')
  await AsyncStorage.clear()
  signIn()
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  vi.restoreAllMocks()
})

describe('the place of an app that keeps its page itself', () => {
  it('comes back after the app was closed, and after a restart, without its first page being drawn before it', async () => {
    const first = open()
    fireEvent.click(await first.findByTestId('open-kitchen'))
    await at(first, 'kitchen')
    first.unmount()
    drawn = []
    const back = open()
    await at(back, 'kitchen')
    expect(new Set(drawn)).toEqual(new Set(['kitchen']))
    back.unmount()
    await placeMemory.flush()
    // Another sign-in session of the same person reads the disk, as a new process does.
    signIn()
    drawn = []
    await at(open(), 'kitchen')
    expect(new Set(drawn)).toEqual(new Set(['kitchen']))
  })

  it('is forgotten when the app says so', async () => {
    const first = open()
    fireEvent.click(await first.findByTestId('open-kitchen'))
    fireEvent.click(first.getByTestId('back'))
    first.unmount()
    await at(open(), 'list')
    await placeMemory.flush()
    expect(await stored()).not.toContain('kitchen')
  })

  it('is not shown to another person, and goes with the session', async () => {
    const first = open()
    fireEvent.click(await first.findByTestId('open-kitchen'))
    await placeMemory.flush()
    signIn('person-b')
    again()
    await at(first, 'list')
    signIn()
    await placeMemory.forget('hub-1')
    first.unmount()
    await at(open(), 'list')
  })

  it('outside a frame it holds what it is given and remembers nothing', async () => {
    const view = mountScreen(React.createElement(Rooms))
    await at(view, 'list')
    fireEvent.click(view.getByTestId('open-attic'))
    await at(view, 'attic')
  })

  it('two parts of the app that ask for one name see one place', async () => {
    const view = open({}, () => React.createElement('div', null, React.createElement(Rooms), React.createElement(Beside)))
    fireEvent.click(await view.findByTestId('open-attic'))
    await waitFor(() => expect(view.getByTestId('beside').textContent).toBe('attic'))
  })
})

function Beside(): React.JSX.Element {
  const { value } = useKitPlace('room')
  return React.createElement('p', { 'data-testid': 'beside' }, String(value))
}

describe('a link', () => {
  it('wins over the place, which is over: the next plain opening is where the person was after the link', async () => {
    await onDisk('room', 'kitchen')
    const linked = open({ initialPath: '/?section=devices', launchSeq: 1 })
    await at(linked, 'list')
    expect(drawn).not.toContain('kitchen')
    linked.unmount()
    await at(open(), 'list')
  })

  it('that reaches an app already open wins too, and what is opened after it is remembered', async () => {
    const view = open()
    fireEvent.click(await view.findByTestId('open-kitchen'))
    again({ initialPath: '/?section=devices', launchSeq: 2 })
    await at(view, 'list')
    fireEvent.click(view.getByTestId('open-attic'))
    await at(view, 'attic')
    view.unmount()
    await at(open(), 'attic')
  })

  it('is over once: hiding the app and showing it again keeps what the person opened since', async () => {
    const view = open({ initialPath: '/?section=devices', launchSeq: 3 })
    fireEvent.click(await view.findByTestId('open-attic'))
    // As `AppFrames` does: a hidden frame is given neither the path nor the number of its launch.
    again({ visible: false })
    await at(view, 'attic')
    again({ initialPath: '/', launchSeq: 5 })
    await at(view, 'attic')
  })

  it('hiding and showing the app keeps a place that cannot be remembered as well; closing it does not', async () => {
    const signed = 'https://host.test/clip?access_token=abc'
    const Clip = (): React.JSX.Element => {
      const { value, set } = useKitPlace('clip')
      return React.createElement('button', { 'data-testid': 'at', onClick: () => set(signed) }, String(value))
    }
    const view = open({ initialPath: '/?section=clips', launchSeq: 7 }, Clip)
    fireEvent.click(await view.findByTestId('at'))
    again({ visible: false })
    again({ initialPath: '/', launchSeq: 9 })
    await at(view, signed)
    view.unmount()
    await at(open({}, Clip), 'null')
    await placeMemory.flush()
    expect(await stored()).not.toContain('access_token')
  })
})

describe('a slow disk', () => {
  /** A read left waiting would hold the next test. */
  let release: () => void = () => undefined
  afterEach(() => release())
  /** The disk answers when told. */
  function slowDisk(): () => void {
    const read = AsyncStorage.getItem.bind(AsyncStorage)
    let answer: () => void = () => undefined
    const told = new Promise<void>((resolve) => (answer = resolve))
    release = () => answer()
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      await told
      return read(key)
    })
    return () => answer()
  }
  const wait = async (ms: number): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

  it('is "not read yet", not "nothing remembered", and a page the app reports meanwhile does not replace the place', async () => {
    await onDisk('room', 'kitchen')
    const answer = slowDisk()
    const Landing = (): React.JSX.Element => {
      const { set } = useKitPlace('room')
      React.useEffect(() => set('attic'), [set])
      return React.createElement(Rooms)
    }
    const view = open({}, Landing)
    await wait(PLACES_READ_WAIT_MS + 50)
    await at(view, 'pending')
    answer()
    await at(view, 'kitchen')
    expect(drawn).not.toContain('attic')
    expect(drawn).not.toContain('list')
  })

  it('what the person opens meanwhile wins', async () => {
    await onDisk('room', 'kitchen')
    const answer = slowDisk()
    const view = open()
    await wait(PLACES_READ_WAIT_MS + 50)
    // A press is a touch first.
    fireEvent.mouseDown(view.getByTestId('open-attic'))
    fireEvent.click(view.getByTestId('open-attic'))
    await at(view, 'attic')
    answer()
    await wait(20)
    await at(view, 'attic')
    await placeMemory.flush()
    expect(await stored()).not.toContain('kitchen')
  })

  // The click alone is what a screen reader sends.
  it.each(['keyDown', 'click'] as const)('in a browser a %s is the person too, without a touch', async (how) => {
    setTestPlatform('web')
    await onDisk('room', 'kitchen')
    slowDisk()
    const Keys = (): React.JSX.Element => {
      const { ready, value, set } = useKitPlace('room')
      const press = (): void => set('attic')
      return React.createElement('button', { 'data-testid': 'at', ...(how === 'click' ? { onClick: press } : { onKeyDown: press }) }, ready ? String(value) : 'pending')
    }
    const view = open({}, Keys)
    await wait(PLACES_READ_WAIT_MS + 50)
    await at(view, 'pending')
    fireEvent[how](view.getByTestId('at'), { key: 'Enter' })
    await at(view, 'attic')
  })

  it('on a phone the click a screen reader sends is the person too', () => {
    const acted = { current: false }
    const { result } = renderHook(() => usePersonActs(acted))
    expect(acted.current).toBe(false)
    Reflect.apply(result.current.onClickCapture ?? (() => undefined), undefined, [{}])
    expect(acted.current).toBe(true)
  })

  it('that never answers does not hold the app for ever', async () => {
    slowDisk()
    const view = open()
    await wait(PLACES_READ_WAIT_MS * 2 + 100)
    await at(view, 'list')
  })
})

describe('a place that takes the app down', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))

  it('Try again starts the app without it', async () => {
    await onDisk('room', 'kitchen')
    failing = 'kitchen'
    const view = open()
    fireEvent.click(await view.findByText('Try again'))
    await at(view, 'list')
  })

  it('is counted on disk while it opens, and dropped after two openings that ended badly', async () => {
    await onDisk('room', 'kitchen')
    const view = open()
    await at(view, 'kitchen')
    await waitFor(async () => expect(await stored()).toContain('"tries":1'))
    view.unmount()
    await waitFor(async () => expect(await stored()).toContain('"tries":0'))
    await onDisk('room', 'kitchen', 2)
    signIn()
    await at(open(), 'list')
  })
})
