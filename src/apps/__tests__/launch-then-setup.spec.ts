/**
 * @vitest-environment jsdom
 *
 * The first-run setup of the phone over what the launch opens (planning#1422): the bridge that offers it and the host that
 * launches run together, in the order of the layout, over a router that queues its navigations as the real one does.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { useLastCameraStore } from '../../store/last-camera-store.js'
import type { AppCatalog } from '../app-catalog.js'
import { LAUNCH_COVER_MAX_MS } from '../app-launch.js'
import { APP_PLACES_STORAGE_KEY, placeMemory } from '../place-memory.js'
import { useAppStore } from '../app-store.js'

const SETUP = '/personal-device-setup'

type Move = { readonly kind: 'push' | 'replace'; readonly path: string } | { readonly kind: 'back' }

const nav = await vi.hoisted(async () => {
  const { create } = await import('zustand')
  interface NavState {
    readonly stack: readonly string[]
    readonly queue: readonly Move[]
  }
  const store = create<NavState>(() => ({ stack: ['/cameras'], queue: [] }))
  const ask = (move: Move): void => store.setState(({ queue }) => ({ queue: [...queue, move] }))
  const moved = (stack: readonly string[], move: Move): readonly string[] =>
    move.kind === 'push' ? [...stack, move.path] : move.kind === 'replace' ? [...stack.slice(0, -1), move.path] : stack.slice(0, -1)
  const router = {
    push: (path: string) => ask({ kind: 'push', path }),
    replace: (path: string) => ask({ kind: 'replace', path }),
    back: () => ask({ kind: 'back' }),
    canGoBack: () => store.getState().stack.length > 1,
  }
  return { store, router, moved }
})
vi.mock('expo-router', async (orig) => ({
  ...(await orig<typeof import('expo-router')>()),
  router: nav.router,
  useRouter: () => nav.router,
  usePathname: () => nav.store((s) => s.stack.at(-1) ?? '/'),
}))

const hub = await vi.hoisted(async () => {
  const { create } = await import('zustand')
  return create<{ readonly catalog: AppCatalog }>(() => ({ catalog: { status: 'pending' } }))
})
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog: hub((s) => s.catalog), refetch: () => undefined }) }))
const session = vi.hoisted(() => ({ token: '' }))
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<typeof import('../../app/ServerProvider.js')>()),
  useServer: () => ({ server: { id: 'hub-a' }, loading: false, token: session.token, sessionToken: session.token }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../connection/server-name.js', () => ({ serverLabelOf: () => 'hub' }))
vi.mock('../../personal-device/use-position-consent.js', () => ({ usePositionQuestion: () => undefined }))
vi.mock('../../personal-device/native.js', async (orig) => ({ ...(await orig<typeof import('../../personal-device/native.js')>()), personalDeviceSupported: () => true }))
vi.mock('../../personal-device/runtime.js', async (orig) => ({ ...(await orig<typeof import('../../personal-device/runtime.js')>()), onForeground: async () => undefined }))
vi.mock('../../personal-device/use-personal-device.js', () => ({ usePersonalDevice: () => ({ serverId: 'hub-a', loaded: true, settings: { setupDone: false, deviceId: null } }) }))
vi.mock('../../screens/personal-device/PersonalDeviceSetupScreen', () => ({ PersonalDeviceSetupScreen: () => null }))

const { AppHost } = await import('../AppHost.js')
const { PersonalDeviceBridge } = await import('../../personal-device/PersonalDeviceBridge.js')
const { SETUP_LOST_MS } = await import('../../personal-device/setup-offer.js')
const { default: SetupRoute } = await import('../../../app/(app)/(active-app)/(viewer)/personal-device-setup')

const answered: AppCatalog = {
  status: 'answered',
  apps: [
    { addonId: 'v', assets: {}, app: { id: 'viewer', label: { key: 'x.v', fallback: 'Viewer' }, icon: { kind: 'glyph', name: 'x' }, entry: { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } },
    { addonId: 'c', assets: {}, app: { id: 'calendar', label: { key: 'x.c', fallback: 'Calendar' }, icon: { kind: 'glyph', name: 'x' }, entry: { kind: 'native', route: '/calendar' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } },
  ],
}

/** The screens of the stack, and the queue emptied in an effect after them. */
function Routes(): React.ReactElement {
  const { stack, queue } = nav.store()
  React.useEffect(() => {
    if (queue.length > 0) nav.store.setState({ stack: queue.reduce(nav.moved, stack), queue: [] })
  }, [stack, queue])
  return React.createElement(React.Fragment, null, ...stack.map((path, index) => (path === SETUP ? React.createElement(SetupRoute, { key: `${String(index)}${path}` }) : null)))
}

function launch(): void {
  mountScreen(React.createElement(React.Fragment, null, React.createElement(PersonalDeviceBridge), React.createElement(Routes), React.createElement(AppHost)))
}
const pause = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await pause(5)
}
const answer = async (catalog: AppCatalog = answered): Promise<void> => {
  act(() => hub.setState({ catalog }))
  await settle()
}
const stack = (): readonly string[] => nav.store.getState().stack

let signIns = 0
beforeEach(async () => {
  resetStubConnection()
  setTestPlatform('ios')
  await placeMemory.forget('hub-a')
  await AsyncStorage.clear()
  signIns += 1
  session.token = `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`
  nav.store.setState({ stack: ['/cameras'], queue: [] })
  hub.setState({ catalog: { status: 'pending' } })
  useLastCameraStore.setState({ launch: 'none' })
  useAppStore.setState({ hydrated: true, launchSettled: false, launchRouted: false, launchPreference: 'last', lastApp: null, active: { appId: null }, carried: null, viewerVisit: null, serverId: 'hub-a' })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the setup of the phone', () => {
  it('is up over an app with a route of its own, which the answer of the hub opens', async () => {
    useAppStore.setState({ lastApp: 'calendar' })
    launch()
    await settle()
    expect(stack()).toEqual(['/cameras'])
    await answer()
    expect(stack()).toEqual(['/calendar', SETUP])
  })

  it('is up over the section the Viewer reopens on', async () => {
    await AsyncStorage.setItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a'), JSON.stringify({ userId: 'person-a', sections: { viewer: { path: '/events', tries: 0, at: 1 } } }))
    launch()
    await settle()
    await answer()
    expect(stack()).toEqual(['/events', SETUP])
  })

  it('is up over the cameras, without the hub having said anything', async () => {
    launch()
    await settle()
    expect(stack()).toEqual(['/cameras', SETUP])
  })

  it('does not come back once the person dismissed it, wherever he goes', async () => {
    useAppStore.setState({ lastApp: 'calendar' })
    launch()
    await answer()
    act(() => nav.router.back())
    await settle()
    act(() => nav.router.push('/camera/7'))
    await pause(SETUP_LOST_MS + 200)
    expect(stack()).toEqual(['/calendar', '/camera/7'])
  })

  it('is asked for again, once, when another page took its place before it was up', async () => {
    launch()
    // The queue holds the setup when another navigation joins it.
    const stop = nav.store.subscribe(({ queue }) => {
      if (queue.length !== 1) return
      stop()
      nav.router.replace('/wall')
    })
    await settle()
    expect(stack()).toEqual(['/cameras', '/wall'])
    await pause(SETUP_LOST_MS + 200)
    expect(stack()).toEqual(['/cameras', '/wall', SETUP])
    await pause(SETUP_LOST_MS + 200)
    expect(stack()).toEqual(['/cameras', '/wall', SETUP])
  })

  it('is not asked for twice when it came up under another page', async () => {
    launch()
    const stop = nav.store.subscribe(({ queue }) => {
      if (queue.length !== 1) return
      stop()
      nav.router.push('/camera/7')
    })
    await settle()
    await pause(SETUP_LOST_MS + 200)
    expect(stack()).toEqual(['/cameras', SETUP, '/camera/7'])
  })

  it('does not wait for ever for a hub that cannot say which apps it has', async () => {
    vi.useFakeTimers()
    useAppStore.setState({ lastApp: 'calendar' })
    launch()
    act(() => hub.setState({ catalog: { status: 'unknown' } }))
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_COVER_MAX_MS - 100))
    expect(stack()).toEqual(['/cameras'])
    await act(async () => vi.advanceTimersByTimeAsync(300))
    expect(stack()).toEqual(['/cameras', SETUP])
  })
})
