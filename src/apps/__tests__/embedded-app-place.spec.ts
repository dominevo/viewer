/**
 * @vitest-environment jsdom
 *
 * A framed app opens on the page the person left (planning#1685), per way it is framed. Mounted for real:
 * `EmbeddedApp`, the app store, the memory and its storage. Faked: the wire, the frame itself and who is signed in.
 */
import { act, cleanup } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ShellOpenAppViewRequest } from '../../auth/desktop-shell.js'
import { mountScreen } from '../../testing/mount.js'
import type { AppFrameProps } from '../app-frame-types.js'
import type { AppInfo, ShellAppEntry } from '../app-catalog.js'
import { useAppStore } from '../app-store.js'
import { bridgeChannel } from '../bridge-channel.js'
import { APP_PLACES_STORAGE_KEY, placeMemory } from '../place-memory.js'
import { scopedStorageKey } from '../../store/server-scope.js'

const HUB = 'http://hub.test:8080'
const env = vi.hoisted(() => ({ token: '', frame: null as AppFrameProps | null, desktop: false, views: [] as { loadAfter: string | null }[], loaded: (): void => undefined }))

vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a', label: 'hub', serverUrl: 'http://hub.test:8080' }, token: env.token, sessionToken: env.token }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => 'http://hub.test:8080' }))
vi.mock('../../connection/hub-origin.js', async (orig) => ({ ...(await orig<object>()), sameHubOrigin: () => true }))
vi.mock('../../platform/capabilities.js', async (orig) => {
  const m = await orig<typeof import('../../platform/capabilities.js')>()
  return { ...m, platformCapabilities: () => ({ ...m.platformCapabilities(), appFrame: env.desktop ? 'present' : 'absent' }), desktopAppViewApi: () => ({}) }
})
vi.mock('../AppFrame.js', () => ({
  AppFrame: (props: AppFrameProps) => {
    env.frame = props
    return null
  },
}))
vi.mock('../DesktopAppView.js', async () => {
  const react = await import('react')
  return {
    DesktopAppView: ({ request, onLoaded }: { request: Omit<ShellOpenAppViewRequest, 'bounds'>; onLoaded: () => void }) => {
      env.loaded = onLoaded
      react.useEffect(() => void env.views.push(request), [])
      return null
    },
  }
})

import { EmbeddedApp } from '../EmbeddedApp.js'

const tokenOf = (userId: string, n: number): string => `h.${Buffer.from(JSON.stringify({ userId, n })).toString('base64')}.s`
const infoOf = (id: string, entry: ShellAppEntry) => ({ addonId: 'addon', app: { id, label: { key: `apps.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } }) as unknown as AppInfo
const ADMIN = infoOf('admin', { kind: 'web', path: '/', auth: 'handoff' })
const PAGE = infoOf('rooms', { kind: 'addon-page', pageId: 'rooms' })

let handoffs: unknown[] = []
let sent: unknown[] = []
let detach: () => void = () => undefined
let signIns = 0

const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
const say = (type: 'ready' | 'path', path: string): void =>
  act(() => env.frame?.onAppMessage?.({ dominevo: 'app-bridge', v: 1, type, path, ...(type === 'path' ? { title: '' } : {}) }))
const navigated = (): unknown[] => sent.filter((m) => typeof m === 'object' && m !== null && Reflect.get(m, 'type') === 'navigate').map((m) => Reflect.get(Object(m), 'path'))

async function open(info: AppInfo = ADMIN, link?: string) {
  env.frame = null
  sent = []
  handoffs = []
  act(() => useAppStore.getState().open({ appId: info.app.id }, link))
  const view = mountScreen(React.createElement(EmbeddedApp, { info, title: 'App' }), {
    hub: {
      'auth.createBrowserHandoff': (input: unknown) => {
        handoffs.push(input)
        return { path: '/api/auth/browser-handoff?code=one-time' }
      },
    },
  })
  await settle()
  return view
}

/** The person was on `path` of the app, and went to another one. */
async function wasOn(path: string, info: AppInfo = ADMIN): Promise<void> {
  const view = await open(info)
  say('ready', '/')
  say('path', path)
  view.unmount()
}

function platform(os: 'web' | 'ios'): void {
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue(os)
}

beforeEach(async () => {
  await placeMemory.forget('hub-a')
  await AsyncStorage.clear()
  signIns += 1
  env.token = tokenOf('person-a', signIns)
  env.desktop = false
  env.views = []
  detach = bridgeChannel.attach((message) => sent.push(message))
})
afterEach(() => {
  cleanup()
  detach()
  vi.restoreAllMocks()
  useAppStore.setState({ active: { appId: null }, entryPath: null })
})

describe('in a WebView signed in by a handoff', () => {
  beforeEach(() => platform('ios'))

  it('the handoff names the page, and nothing navigates once it is there', async () => {
    await wasOn('/devices/7?tab=a&code=x')
    await open()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7?tab=a' }])
    say('ready', '/devices/7?tab=a')
    expect(navigated()).toEqual([])
  })

  it('a hub that lands on Home is navigated from there, and the landing is not remembered', async () => {
    await wasOn('/devices/7')
    const view = await open()
    say('ready', '/')
    say('path', '/')
    expect(navigated()).toEqual(['/devices/7'])
    view.unmount()
    await open()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })

  it('a link wins, and is where the app opens next', async () => {
    await wasOn('/devices/7')
    const view = await open(ADMIN, '/history')
    expect(handoffs).toEqual([{ destination: 'admin' }])
    say('ready', '/')
    say('path', '/')
    expect(navigated()).toEqual(['/history'])
    say('path', '/history')
    view.unmount()
    await open()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/history' }])
  })

  it('a link to the app already on screen goes to its page', async () => {
    await open()
    say('ready', '/')
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/history'))
    expect(navigated()).toEqual(['/history'])
    expect(useAppStore.getState().entryPath).toBeNull()
  })

  it('a link that comes while the remembered page is still opening wins too, and is where the app opens next', async () => {
    await wasOn('/devices/7')
    const view = await open()
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/history'))
    say('ready', '/devices/7')
    say('path', '/devices/7')
    expect(navigated()).toEqual(['/history'])
    say('path', '/history')
    view.unmount()
    await open()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/history' }])
  })

  it('the same on a hub that lands on Home', async () => {
    await wasOn('/devices/7')
    const view = await open()
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/history'))
    say('ready', '/')
    say('path', '/history')
    expect(navigated()).toEqual(['/history'])
    view.unmount()
    await open()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/history' }])
  })

  it('an addon page stays inside its own mount', async () => {
    await wasOn('/system/nodes', PAGE)
    await open(PAGE)
    expect(handoffs).toEqual([{ destination: 'admin' }])
    cleanup()
    await wasOn('/app/rooms/kitchen', PAGE)
    await open(PAGE)
    expect(handoffs).toEqual([{ destination: 'admin', next: '/app/rooms/kitchen' }])
  })

  it('a reload stays on the page', async () => {
    await open()
    say('ready', '/')
    say('path', '/devices/7')
    handoffs = []
    const { frameController } = await import('../frame-controller.js')
    act(() => void frameController.reload())
    await settle()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })

  it('a page that fails twice in a row is dropped: the third opening is the root', async () => {
    await wasOn('/broken')
    for (let run = 0; run < 2; run += 1) {
      const view = await open()
      expect(handoffs).toEqual([{ destination: 'admin', next: '/broken' }])
      act(() => env.frame?.onFrameFailed?.())
      view.unmount()
    }
    await open()
    expect(handoffs).toEqual([{ destination: 'admin' }])
  })

  it('the next person on the hub opens the root', async () => {
    await wasOn('/devices/7')
    await placeMemory.flush()
    env.token = tokenOf('person-b', signIns)
    await open()
    expect(handoffs).toEqual([{ destination: 'admin' }])
  })
})

describe('in an iframe on the hub origin', () => {
  beforeEach(() => platform('web'))

  it('the frame is loaded on the page', async () => {
    await wasOn('/devices/7?tab=a')
    await open()
    expect(env.frame?.uri).toBe(`${HUB}/devices/7?tab=a`)
    say('ready', '/devices/7?tab=a')
    expect(navigated()).toEqual([])
  })

  it('a link is navigated to from the start of the app', async () => {
    await wasOn('/devices/7')
    await open(ADMIN, '/history')
    expect(env.frame?.uri).toBe(`${HUB}/`)
    say('ready', '/')
    expect(navigated()).toEqual(['/history'])
  })

  it('a link that comes while the page is starting wins over the remembered one, though the page says ready twice', async () => {
    await wasOn('/devices/7')
    const view = await open()
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/devices'))
    say('ready', '/devices/7')
    say('path', '/devices/7')
    say('ready', '/devices/7')
    expect(navigated()).toEqual(['/devices', '/devices'])
    say('path', '/devices')
    view.unmount()
    await open()
    expect(env.frame?.uri).toContain('/devices')
    expect(env.frame?.uri).not.toContain('/devices/7')
  })

  it('and one that comes between the two', async () => {
    await wasOn('/devices/7')
    await open()
    say('ready', '/devices/7')
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/devices'))
    say('ready', '/devices/7')
    expect(navigated()).toEqual(['/devices', '/devices'])
  })
})

describe('in the desktop view, which reports no path', () => {
  it('a link it showed does not become where it opens for ever', async () => {
    platform('web')
    env.desktop = true
    const view = await open(ADMIN, '/history')
    expect(env.views.at(-1)?.loadAfter).toBe('/history')
    act(() => env.loaded())
    view.unmount()
    await open()
    expect(env.views).toHaveLength(2)
    expect(env.views.at(-1)?.loadAfter ?? null).toBeNull()
  })
})

describe('after a restart', () => {
  it('the frame waits for the page read from the disk', async () => {
    platform('ios')
    env.token = tokenOf('person-a', signIns + 1000)
    await AsyncStorage.setItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a'), JSON.stringify({ userId: 'person-a', frames: { admin: { path: '/devices/7', tries: 0, at: 1 } } }))
    const read = AsyncStorage.getItem.bind(AsyncStorage)
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      return read(key)
    })
    await open()
    expect(handoffs).toEqual([])
    await act(async () => new Promise((resolve) => setTimeout(resolve, 60)))
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })
})
