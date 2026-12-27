/**
 * @vitest-environment jsdom
 *
 * #942 — switching app and coming back reopens the plugin where the operator was, not on its home.
 * The shell keeps one frame in one slot, so the memory lives outside it: the container the host hands
 * the plugin records every state change and starts from the stored state on the next mount.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import React from 'react'
import { View } from 'react-native'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import type { PluginLoad } from '../plugin-loader.js'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { APP_PLACES_STORAGE_KEY, placeMemory } from '../../apps/place-memory.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { pruneRoutes } from '../plugin-nav-memory.js'

interface ContainerProps {
  initialState?: unknown
  onStateChange?: (s: unknown) => void
  children?: React.ReactNode
}
const nav = vi.hoisted(() => ({ props: [] as ContainerProps[], hubId: 'hub-1' as string | null, token: 'session-1' }))
const played = vi.hoisted(() => ({ count: 0 }))
const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))

vi.mock('../../data/use-me.js', () => ({ useIsAdmin: () => false }))
vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => load.result,
}))
vi.mock('@react-navigation/native', async () => {
  const react = await import('react')
  return {
    NavigationIndependentTree: ({ children }: { children: unknown }) => children,
    NavigationRouteContext: react.createContext(undefined),
    NavigationContainer: (props: ContainerProps) => {
      if (JSON.stringify(props.initialState ?? null).includes('Unknown')) throw new Error('state the navigator cannot render')
      nav.props.push(props)
      return props.children ?? null
    },
  }
})
vi.mock('react-native-video', async () => {
  const react = await import('react')
  return {
    default: react.forwardRef(() => {
      react.useEffect(() => void (played.count += 1), [])
      return null
    }),
  }
})
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', sessionToken: nav.token, server: nav.hubId === null ? null : { id: nav.hubId } }),
}))

import { PluginAppFrame } from '../PluginAppFrame.js'
import { NavigationRouteContext } from '@react-navigation/native'
import { AppSections } from '../AppSections.js'
import { SectionScopeContext } from '../app-sections-scope.js'
import { MarkingVideo } from '../marking-video.js'
import { PluginNavMemoryContext, RememberingNavigationContainer, useNonRestorableRoute } from '../remembering-navigation.js'

const infoV = (version: string) =>
  ({
    addonId: 'addon-media',
    app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version } },
  }) as never
/** The memory the frame uses: this sign-in, this hub, this app. */
function memory(hubId = 'hub-1', token = nav.token) {
  const session = placeMemory.session(hubId, token)
  if (session === null) throw new Error('nobody is signed in')
  return session.nav('addon-media', 'media', '1')
}

const HOME = { routes: [{ name: 'Browse' }] }
const SEARCH = { index: 1, routes: [{ name: 'Browse' }, { name: 'Search' }] }

/** A screen that must not come back by itself, under a route of the given key. */
function Screen({ routeKey, via }: { routeKey: string; via: 'hook' | 'video' }): React.JSX.Element {
  const Inner = (): React.JSX.Element | null => {
    useNonRestorableRoute()
    return null
  }
  return React.createElement(
    NavigationRouteContext.Provider,
    { value: { key: routeKey, name: 'Anything' } as never },
    via === 'hook' ? React.createElement(Inner) : React.createElement(MarkingVideo, {} as never),
  )
}

/** What the media plugin does: builds its container from the entry path. */
function rootWith(children?: React.ReactNode) {
  return (): React.JSX.Element => React.createElement(RememberingNavigationContainer, { initialState: HOME, children })
}

function open(opts: { initialPath?: string; version?: string; root?: () => React.JSX.Element } = {}) {
  load.result = { status: 'ok', component: opts.root ?? rootWith(), from: 'cache', build: opts.version ?? '1', cost: { bytes: 1, readMs: 0, evalMs: 0 } } as unknown as PluginLoad
  return mountScreen(
    React.createElement(PluginAppFrame, { info: infoV(opts.version ?? '1'), title: 'Media', ...(opts.initialPath === undefined ? {} : { initialPath: opts.initialPath }) }),
    { hub: {} },
  )
}
const lastProps = () => nav.props.at(-1)

let signIns = 1
beforeEach(async () => {
  nav.props.length = 0
  nav.hubId = 'hub-1'
  // Each test is a new sign-in on a clean phone.
  await placeMemory.forget('hub-1')
  await AsyncStorage.clear()
  signIns += 1
  nav.token = `session-${String(signIns)}`
  useAppStore.setState({ active: { appId: 'media' }, lastApp: 'media', lastAppByServer: {}, serverId: null, carried: null, failedApp: null })
})
afterEach(cleanup)

/** Open, navigate to `state`, leave (unmount), and come back. */
async function roundTrip(state: unknown, opts: Parameters<typeof open>[0] = {}, back: Parameters<typeof open>[0] = opts) {
  const first = open(opts)
  await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
  lastProps()?.onStateChange?.(state)
  first.unmount()
  nav.props.length = 0
  open(back)
  await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
  return lastProps()?.initialState
}

describe('plugin navigation survives an app switch', () => {
  it('reopens on the stored state after the frame was unmounted and mounted again', async () => {
    expect(await roundTrip(SEARCH)).toEqual(SEARCH)
  })

  it('keeps the plugin-provided initial state when nothing was stored', async () => {
    open()
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(lastProps()?.initialState).toEqual(HOME)
  })

  it('an explicit entry path (a deep link) wins over the memory, and a later round trip returns to it', async () => {
    memory().remember(SEARCH)
    const view = open({ initialPath: '/series/7' })
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(lastProps()?.initialState).toEqual(HOME)
    view.unmount()
    nav.props.length = 0
    open()
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(lastProps()?.initialState).toMatchObject({ routes: HOME.routes })
  })

  it('an update of the app keeps the place', async () => {
    expect(await roundTrip(SEARCH, { version: '1' }, { version: '2' })).toEqual(SEARCH)
  })

  it('records and restores nothing without a memory scope (no hub yet)', () => {
    render(React.createElement(rootWith()))
    lastProps()?.onStateChange?.(SEARCH)
    cleanup()
    nav.props.length = 0
    render(React.createElement(rootWith()))
    expect(lastProps()?.initialState).toEqual(HOME)
    expect(memory().recall()).toBeUndefined()
  })

  it('a hub switch keeps the place on the hub that was left and shows nothing of it on the other', async () => {
    expect(await roundTrip(SEARCH)).toEqual(SEARCH)
    useAppStore.getState().switchServer('hub-2')
    expect(memory('hub-2').recall()).toBeUndefined()
    expect(memory('hub-1').recall()).toEqual(SEARCH)
  })

  it('the end of the session leaves nothing to the next sign-in', async () => {
    expect(await roundTrip(SEARCH)).toEqual(SEARCH)
    await placeMemory.forget('hub-1')
    expect(memory().recall()).toBeUndefined()
    expect(memory('hub-1', 'next-person').recall()).toBeUndefined()
  })

  it('falls back to the plugin state when the stored one cannot be rendered', async () => {
    memory().remember({ routes: [{ name: 'Browse' }, { name: 'Unknown' }] })
    open()
    await waitFor(() => expect(lastProps()?.initialState).toEqual(HOME))
    expect(memory().recall()).toBeUndefined()
  })
})

describe('a route that must not come back', () => {
  const STATE = { index: 2, routes: [{ name: 'Browse', key: 'b' }, { name: 'Movie', key: 'm' }, { name: 'Anything', key: 'p' }] }

  it.each(['hook', 'video'] as const)('a screen that says so (%s) is left out, whatever the route is called', async (via) => {
    const root = rootWith(React.createElement(Screen, { routeKey: 'p', via }))
    const restored = await roundTrip(STATE, { root })
    expect(restored).toEqual({ index: 1, routes: [{ name: 'Browse', key: 'b' }, { name: 'Movie', key: 'm' }] })
  })

  it('does nothing outside a frame that keeps a memory', () => {
    expect(() => render(React.createElement(Screen, { routeKey: 'p', via: 'hook' }))).not.toThrow()
  })
})

describe('pruneRoutes', () => {
  const marked = new Set(['x'])

  it('cuts nested routes and recomputes the focus', () => {
    const state = { index: 1, routes: [{ name: 'Tabs', key: 't', state: { index: 1, routes: [{ name: 'A', key: 'a' }, { name: 'B', key: 'x' }] } }, { name: 'Other', key: 'o' }] }
    expect(pruneRoutes(state, marked)).toEqual({ index: 1, routes: [{ name: 'Tabs', key: 't', state: { index: 0, routes: [{ name: 'A', key: 'a' }] } }, { name: 'Other', key: 'o' }] })
  })

  it('a middle route: focus stays on the last kept route up to the old one', () => {
    const state = { index: 1, routes: [{ name: 'A', key: 'a' }, { name: 'M', key: 'x' }, { name: 'C', key: 'c' }] }
    expect(pruneRoutes(state, marked)).toEqual({ index: 0, routes: [{ name: 'A', key: 'a' }, { name: 'C', key: 'c' }] })
    expect(pruneRoutes({ ...state, index: 2 }, marked)?.index).toBe(1)
  })

  it('focus on a removed first route lands on the first kept one', () => {
    expect(pruneRoutes({ index: 0, routes: [{ name: 'M', key: 'x' }, { name: 'C', key: 'c' }] }, marked)).toEqual({ index: 0, routes: [{ name: 'C', key: 'c' }] })
  })

  it('a route whose nested state empties keeps its place, without the nested state', () => {
    const state = { index: 0, routes: [{ name: 'Tabs', key: 't', state: { routes: [{ name: 'P', key: 'x' }] } }] }
    expect(pruneRoutes(state, marked)).toEqual({ index: 0, routes: [{ name: 'Tabs', key: 't' }] })
  })

  it('everything removed leaves no state; the memory then recalls nothing', () => {
    expect(pruneRoutes({ routes: [{ name: 'P', key: 'x' }] }, marked)).toBeUndefined()
    memory().remember({ routes: [{ name: 'P', key: 'x' }] })
    memory().markNonRestorable('x', 'P')
    expect(memory().recall()).toBeUndefined()
  })
})

describe('the section of an app without a navigation container', () => {
  const Root = (): React.JSX.Element =>
    React.createElement(AppSections, { sections: ['devices', 'rooms'].map((id) => ({ id, label: id, icon: 'film' as const, render: () => React.createElement('p', { 'data-testid': `body-${id}` }) })) })

  it('comes back after a round trip, and gives way to a link', async () => {
    const first = open({ root: Root })
    fireEvent.click(await first.findByTestId('app-section-rooms'))
    first.unmount()
    const back = open({ root: Root })
    expect(await back.findByTestId('body-rooms')).toBeTruthy()
    back.unmount()
    const linked = open({ root: Root, initialPath: '/?section=devices' })
    expect(await linked.findByTestId('body-devices')).toBeTruthy()
  })
})

describe('a video in a restored screen', () => {
  const PLAY = { index: 2, routes: [{ name: 'Browse', key: 'b' }, { name: 'Movie', key: 'm' }, { name: 'Play', key: 'p' }] }
  /** The app with its player on the route in front; the video comes once the hub has answered (`loaded`). */
  let loaded = false
  let answered: () => void = () => undefined
  const Player = (): React.JSX.Element | null => {
    const [, tick] = React.useState(0)
    answered = () => tick((n) => n + 1)
    const props = lastContainer()
    const front = props?.routes.at(-1)
    if (front?.name !== 'Play') return null
    if (!loaded) return React.createElement(View, { testID: 'player' })
    return React.createElement(NavigationRouteContext.Provider, { value: { key: front.key ?? 'made-by-the-router', name: front.name } as never }, React.createElement(MarkingVideo, { testID: 'video' } as never))
  }
  const lastContainer = (): { routes: { name: string; key?: string }[] } | undefined => lastProps()?.initialState as never
  const Root = (): React.JSX.Element => React.createElement(RememberingNavigationContainer, { initialState: HOME, children: React.createElement(Player) })

  beforeEach(async () => {
    loaded = false
    played.count = 0
    // What a run killed before its video mounted leaves: the player's route, and no word that it plays.
    nav.token = `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`
    await AsyncStorage.setItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-1'), JSON.stringify({ userId: 'person-a', navs: { 'addon-media|media': { state: PLAY, playing: [], build: '1', tries: 0, at: 1 } } }))
  })

  it('never plays: the person is one screen below it, and the name is learnt', async () => {
    loaded = true
    const view = open({ root: Root })
    await waitFor(() => expect(lastContainer()?.routes.map((route) => route.name)).toEqual(['Browse', 'Movie']))
    expect(view.queryByTestId('video')).toBeNull()
    expect(played.count).toBe(0)
    await placeMemory.flush()
    const disk = await AsyncStorage.getItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-1'))
    expect(disk).toContain('"playing":["Play"]')
    expect(disk).not.toContain('"name":"Play"')
  })

  it('plays when the person has touched the app since', async () => {
    const view = open({ root: Root })
    const screen = await view.findByTestId('player')
    fireEvent.mouseDown(screen)
    fireEvent.mouseUp(screen)
    loaded = true
    act(() => answered())
    await waitFor(() => expect(played.count).toBe(1))
  })

  it('and not when nobody has', async () => {
    const view = open({ root: Root })
    await view.findByTestId('player')
    loaded = true
    act(() => answered())
    await waitFor(() => expect(lastContainer()?.routes).toHaveLength(2))
    expect(played.count).toBe(0)
  })

  it('nor when the place is what a link opened, whose routes have no key yet', async () => {
    loaded = true
    const bare = { index: PLAY.index, routes: PLAY.routes.map(({ name }) => ({ name })) }
    await AsyncStorage.setItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-1'), JSON.stringify({ userId: 'person-a', navs: { 'addon-media|media': { state: bare, playing: [], build: '1', tries: 0, at: 1 } } }))
    open({ root: Root })
    await waitFor(() => expect(lastContainer()?.routes.map((route) => route.name)).toEqual(['Browse', 'Movie']))
    expect(played.count).toBe(0)
  })

  it('a slow disk is waited for: the app does not start on its home', async () => {
    const read = AsyncStorage.getItem.bind(AsyncStorage)
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 40))
      return read(key)
    })
    open({ root: Root })
    await waitFor(() => expect(nav.props.length).toBeGreaterThan(0))
    expect(nav.props[0]?.initialState).toEqual(PLAY)
    vi.restoreAllMocks()
  })

  it('plays in an app a link opened', async () => {
    loaded = true
    const Linked = (): React.JSX.Element => React.createElement(RememberingNavigationContainer, { initialState: PLAY, children: React.createElement(Player) })
    open({ root: Linked, initialPath: '/play/7' })
    await waitFor(() => expect(played.count).toBe(1))
  })
})

describe('a remembered place that takes the app down from outside its screen', () => {
  let broken: 'persistent' | 'onChange' | 'container' = 'persistent'
  const Bad = (): React.JSX.Element => {
    throw new Error('cannot be drawn')
  }
  const section = (id: string) => ({ id, label: id, icon: 'home', render: () => React.createElement(View, { testID: `shown-${id}` }) })
  const Bar = (): React.JSX.Element => {
    const scope = React.useContext(SectionScopeContext)
    const onTwo = scope?.recall('app') === 'two'
    return React.createElement(AppSections, {
      sections: [section('one'), section('two')],
      persistent: broken === 'persistent' && onTwo ? React.createElement(Bad) : null,
      onChange: () => {
        if (broken === 'onChange') throw new Error('told about a section it cannot open')
      },
    })
  }
  const Beside = (): React.JSX.Element => {
    const scope = React.useContext(PluginNavMemoryContext)
    const [place] = React.useState(() => scope?.memory.recall())
    return place === undefined ? React.createElement(View, { testID: 'shown-one' }) : React.createElement(Bad)
  }

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    nav.token = `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`
    await AsyncStorage.setItem(
      scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-1'),
      JSON.stringify({ userId: 'person-a', navs: { 'addon-media|media': { state: SEARCH, playing: [], build: '1', tries: 0, at: 1 } }, sections: { 'addon-media|media': { path: 'two', tries: 0, at: 1 } } }),
    )
  })
  afterEach(() => void vi.restoreAllMocks())

  it.each(['persistent', 'onChange', 'container'] as const)('%s: Try again starts the app fresh', async (where) => {
    broken = where
    const view = open({ root: where === 'container' ? Beside : Bar })
    fireEvent.click(await view.findByText('Try again'))
    expect(await view.findByTestId('shown-one')).toBeTruthy()
    expect(view.queryByText('Try again')).toBeNull()
  })
})
