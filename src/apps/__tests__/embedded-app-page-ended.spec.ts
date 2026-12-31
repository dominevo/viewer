/**
 * @vitest-environment jsdom
 *
 * A framed app's page that the system ended is opened again (planning#1775). Mounted for real: `EmbeddedApp`, the app
 * store and the place memory. Faked: the wire, the frame itself and who is signed in.
 */
import { act, cleanup, type RenderResult } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../lib/logger.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import type { AppFrameProps } from '../app-frame-types.js'
import type { AppInfo } from '../app-catalog.js'
import { useAppStore } from '../app-store.js'
import { bridgeChannel } from '../bridge-channel.js'
import { navigateMessage } from '../bridge-host.js'
import { PAGE_END_WINDOW_MS } from '../page-end.js'
import { placeMemory } from '../place-memory.js'
import { GENERAL_SETTINGS_PATH } from '../shell-model.js'

const env = vi.hoisted(() => ({ token: '', frame: null as AppFrameProps | null }))

vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a', label: 'hub', serverUrl: 'http://hub.test:8080' }, token: env.token, sessionToken: env.token }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => 'http://hub.test:8080' }))
vi.mock('../AppFrame.js', async () => {
  const react = await import('react')
  return {
    AppFrame: (props: AppFrameProps) => {
      env.frame = props
      react.useEffect(
        () => () => {
          env.frame = null
        },
        [],
      )
      return null
    },
  }
})

import { EmbeddedApp } from '../EmbeddedApp.js'

const ADMIN = {
  addonId: 'addon',
  app: { id: 'admin', label: { key: 'apps.admin', fallback: 'admin' }, icon: { kind: 'glyph', name: 'layers' }, entry: { kind: 'web', path: '/', auth: 'handoff' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
} as unknown as AppInfo

let handoffs: unknown[] = []
/** How many of the next handoffs are refused, and how the connection check answers. */
let refused = 0
let confirmed = true
let signIns = 0
let view: RenderResult

const element = (): React.ReactElement => React.createElement(EmbeddedApp, { info: ADMIN, title: 'App' })
const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
const say = (type: 'ready' | 'path', path: string): void =>
  act(() => env.frame?.onAppMessage?.({ dominevo: 'app-bridge', v: 1, type, path, ...(type === 'path' ? { title: '' } : {}) }))
const appState = async (next: 'active' | 'background'): Promise<void> => {
  act(() => emitAppState(next))
  await settle()
}
const end = async (): Promise<void> => {
  const frame = env.frame
  expect(frame).not.toBeNull()
  act(() => frame?.onPageEnded?.())
  await settle()
}
const openFailed = (): boolean => view.queryByText(/reload/i) !== null

/** The app is open and the person is on `path`. */
async function openOn(path: string): Promise<void> {
  env.frame = null
  act(() => useAppStore.getState().open({ appId: 'admin' }))
  view = mountScreen(element(), {
    hub: {
      'auth.me': () => {
        if (!confirmed) throw new Error('no answer')
        return { id: 1 }
      },
      'auth.createBrowserHandoff': (input: unknown) => {
        handoffs.push(input)
        if (refused > 0) {
          refused -= 1
          throw new Error('socket closed')
        }
        return { path: '/api/auth/browser-handoff?code=one-time' }
      },
    },
  })
  await settle()
  say('ready', '/')
  say('path', path)
  handoffs = []
}

beforeEach(async () => {
  await placeMemory.forget('hub-a')
  await AsyncStorage.clear()
  signIns += 1
  env.token = `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`
  handoffs = []
  refused = 0
  confirmed = true
  resetStubConnection()
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue('ios')
})
afterEach(() => {
  cleanup()
  resetStubConnection()
  vi.useRealTimers()
  vi.restoreAllMocks()
  useAppStore.setState({ active: { appId: null }, entryPath: null })
})

describe('a framed page the system ended', () => {
  it('in front, is opened again at once on the page the person was on', async () => {
    await openOn('/devices/7?tab=a')
    await end()
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7?tab=a' }])
    expect(env.frame).not.toBeNull()
  })

  it('in the background, is opened again only at the return', async () => {
    await openOn('/devices/7')
    await appState('background')
    await end()
    expect(handoffs).toEqual([])
    // The dead web view is gone meanwhile: it cannot be used again.
    expect(env.frame).toBeNull()
    await appState('active')
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })

  it('waits for the connection', async () => {
    await openOn('/devices/7')
    setStubConnection({ state: 'connecting' })
    await end()
    expect(handoffs).toEqual([])
    setStubConnection({ state: 'connected' })
    // The stub tells nobody: something else has to draw the screen again.
    await appState('background')
    await appState('active')
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })

  it('hidden under a shell page, is opened again when it is shown', async () => {
    await openOn('/devices/7')
    setTestPathname(GENERAL_SETTINGS_PATH)
    await end()
    expect(handoffs).toEqual([])
    setTestPathname('/')
    await appState('background')
    await appState('active')
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
  })

  it('one end said twice by the same view is one', async () => {
    await openOn('/devices/7')
    await appState('background')
    const frame = env.frame
    act(() => {
      frame?.onPageEnded?.()
      frame?.onPageEnded?.()
      frame?.onPageEnded?.()
    })
    await appState('active')
    expect(openFailed()).toBe(false)
    expect(handoffs).toHaveLength(1)
  })

  it('that keeps ending shows that it could not open, and Reload starts over', async () => {
    await openOn('/devices/7')
    await end()
    await end()
    expect(openFailed()).toBe(false)
    await end()
    expect(openFailed()).toBe(true)
    expect(env.frame).toBeNull()
    expect(handoffs).toHaveLength(2)
    const { frameController } = await import('../frame-controller.js')
    act(() => void frameController.reload())
    await settle()
    await end()
    expect(openFailed()).toBe(false)
    expect(handoffs).toHaveLength(4)
  })

  it('that ends now and then is always opened again', async () => {
    await openOn('/devices/7')
    const real = Date.now.bind(Date)
    let later = 0
    vi.spyOn(Date, 'now').mockImplementation(() => real() + later)
    for (let i = 0; i < 4; i += 1) {
      later += PAGE_END_WINDOW_MS + 1
      await end()
    }
    expect(openFailed()).toBe(false)
    expect(handoffs).toHaveLength(4)
  })

  it('whose reopening is refused is tried once more, after the connection answered', async () => {
    await openOn('/devices/7')
    refused = 1
    await end()
    expect(handoffs).toEqual([
      { destination: 'admin', next: '/devices/7' },
      { destination: 'admin', next: '/devices/7' },
    ])
    expect(env.frame).not.toBeNull()
    expect(openFailed()).toBe(false)
  })

  it('refused twice shows that it could not open', async () => {
    await openOn('/devices/7')
    refused = 2
    await end()
    expect(openFailed()).toBe(true)
    expect(handoffs).toHaveLength(2)
  })

  it('refused while the connection does not answer is not asked again', async () => {
    await openOn('/devices/7')
    refused = 1
    confirmed = false
    await end()
    expect(openFailed()).toBe(true)
    expect(handoffs).toHaveLength(1)
  })

  it('that the person reloads and is refused is not tried again', async () => {
    await openOn('/devices/7')
    const { frameController } = await import('../frame-controller.js')
    refused = 1
    act(() => void frameController.reload())
    await settle()
    expect(openFailed()).toBe(true)
    expect(handoffs).toHaveLength(1)
  })

  it('an end told by an earlier load changes nothing', async () => {
    await openOn('/devices/7')
    const old = env.frame
    const { frameController } = await import('../frame-controller.js')
    act(() => void frameController.reload())
    await settle()
    handoffs = []
    act(() => old?.onPageEnded?.())
    await settle()
    expect(handoffs).toEqual([])
    expect(env.frame).not.toBeNull()
  })

  it('reloaded by the person while ended is loaded once', async () => {
    await openOn('/devices/7')
    await appState('background')
    await end()
    const { frameController } = await import('../frame-controller.js')
    act(() => void frameController.reload())
    await settle()
    // As any Reload: at once, without waiting for the return.
    expect(handoffs).toHaveLength(1)
    await appState('active')
    expect(handoffs).toEqual([{ destination: 'admin', next: '/devices/7' }])
    expect(env.frame).not.toBeNull()
  })

  it('opens on the link that came while it was ended', async () => {
    await openOn('/devices/7')
    await appState('background')
    await end()
    act(() => useAppStore.getState().open({ appId: 'admin' }, '/events'))
    await settle()
    await appState('active')
    // The link wins over the remembered page: nothing is named to the handoff, and the new page is told.
    expect(handoffs).toEqual([{ destination: 'admin' }])
    const sent = vi.spyOn(bridgeChannel, 'send')
    say('ready', '/')
    expect(sent).toHaveBeenCalledWith(navigateMessage('/events'))
    expect(useAppStore.getState().entryPath).toBeNull()
  })

  it('after two reopenings is still on the page the person was on', async () => {
    await openOn('/devices/7?tab=a')
    // The reopened pages say nothing before they are ended again.
    await end()
    await end()
    expect(handoffs).toEqual([
      { destination: 'admin', next: '/devices/7?tab=a' },
      { destination: 'admin', next: '/devices/7?tab=a' },
    ])
    expect(env.frame).not.toBeNull()
  })

  it('says so in the log, without a query', async () => {
    const info = vi.spyOn(log, 'info')
    const warn = vi.spyOn(log, 'warn')
    await openOn('/devices/7?tab=a&code=secret')
    await appState('background')
    await end()
    expect(warn).toHaveBeenCalledWith('apps', 'app page ended', { appId: 'admin', platform: 'ios', inFront: false, sinceLoadMs: expect.any(Number), path: '/devices/7' })
    await appState('active')
    expect(info).toHaveBeenCalledWith('apps', 'app page opened again', { appId: 'admin', platform: 'ios', path: '/devices/7' })
    await end()
    await end()
    expect(warn).toHaveBeenCalledWith('apps', 'app page keeps ending, given up', { appId: 'admin', platform: 'ios', path: '/devices/7' })
    expect(JSON.stringify([...info.mock.calls, ...warn.mock.calls])).not.toContain('secret')
  })
})
