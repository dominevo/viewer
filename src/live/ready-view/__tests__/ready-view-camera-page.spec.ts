/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the camera page with the ready page behind it: see-through at its picture and only there, only while
 * it is at rest, only over the tabs; and without the switch, nothing of all this.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { UIManager } from 'react-native'

import '../../../app/i18n.js'
import { mountScreen } from '../../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../../testing/webview-control.js'
import { IPHONE_LANDSCAPE, IPHONE_PORTRAIT, setTestViewport } from '../../../testing/viewport-control.js'
import { CameraDetailScreen } from '../../../screens/CameraDetailScreen.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { ReadyViewHost } from '../ReadyViewHost.js'
import { readyView, READY_VIEW_BUILD_DELAY_MS } from '../ready-view.js'
import { LEAVING_GIVE_UP_MS, PAGE_SETTLE_FALLBACK_MS, PLACE_GIVE_UP_MS, isOverTabs } from '../use-ready-view-stage.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../app/ServerProvider.js', async (original) => {
  const real = await original<typeof import('../../../app/ServerProvider.js')>()
  return { ...real, useServer: () => ({ ...real.useServer(), token: 'test-token' }) }
})

/** The navigator: what is under the page, and the guard on the way out. */
const nav = vi.hoisted(() => ({
  under: '(tabs)',
  guarded: false,
  onHeld: (_event: { data: { action: object } }): void => undefined,
  dispatched: [] as object[],
}))
vi.mock('expo-router', async (original) => {
  const real = await original<typeof import('expo-router')>()
  const navigation = {
    setOptions: () => undefined,
    addListener: () => () => undefined,
    dispatch: (action: object) => void nav.dispatched.push(action),
    getParent: () => ({ setOptions: () => undefined }),
    getState: () => ({ routes: [{ name: nav.under }, { name: 'camera/[id]' }] }),
  }
  return { ...real, useNavigation: () => navigation }
})
vi.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (guarded: boolean, onHeld: typeof nav.onHeld) => {
    if (guarded) nav.onHeld = onHeld
    nav.guarded = guarded
  },
}))

/** Marks the player on the page: it draws this inside its own box. */
vi.mock('../../../components/camera/StreamPoster.js', async () => {
  const react = await import('react')
  return { StreamPoster: () => react.createElement('i', { 'data-testid': 'poster' }) }
})
/** Everything the player is in, up to the page's root, that would paint over the picture. */
function opaqueAroundPlayer(): string[] {
  const root = q('ready-view-backdrop')?.parentElement ?? null
  const cover = q('poster')?.parentElement ?? null
  if (root === null || cover === null) throw new Error('no player over a backdrop')
  const found: string[] = []
  for (let el = cover.parentElement; el !== null; el = el.parentElement) {
    const { backgroundColor } = getComputedStyle(el)
    if (!['', 'transparent', 'rgba(0, 0, 0, 0)'].includes(backgroundColor)) found.push(backgroundColor)
    if (el === root) return found
  }
  throw new Error('the player is not on the page')
}

/** The bar with the transport, under the picture when the phone is upright. */
function playbackBar(): string {
  const bar = document.querySelector('[role="toolbar"][aria-label="Playback controls"]')
  if (bar === null) throw new Error('no playback bar')
  const { margin, backgroundColor } = getComputedStyle(bar)
  return `${margin} ${backgroundColor}`
}

const HUB = { 'deviceManager.listAll': [{ id: 1, name: 'Front door', isCamera: true, online: true }] }
const q = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
const tick = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
const answer = async (): Promise<void> => {
  const last = injectedWebViewScripts().filter((s) => s.includes('.takeCamera(')).at(-1) ?? ''
  const request = /"request":"([^"]+)"/.exec(last)?.[1]
  await act(async () => emitWebViewMessage({ type: 'pageCamera', request, deviceId: 1, caps: ['waiting'] }))
  await act(async () => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
}
const setSwitch = (on: boolean): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, readyLiveView: on } }))

let push: () => void = () => undefined
function App(): React.ReactElement {
  const [pushed, setPushed] = React.useState(false)
  React.useEffect(() => {
    push = () => setPushed(true)
  }, [])
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(ReadyViewHost),
    pushed ? React.createElement(CameraDetailScreen, { deviceId: 1 }) : null,
  )
}
/** The host as the tabs have it, its page loaded and waiting, and the camera page over it. */
async function openCamera(): Promise<void> {
  mountScreen(React.createElement(App), { hub: HUB })
  act(() => readyView.ownPage()())
  await tick(READY_VIEW_BUILD_DELAY_MS)
  await act(async () => emitWebViewMessage({ type: 'pageCamera', request: null, deviceId: null, caps: ['waiting'] }))
  await act(async () => push())
}
const webViews = (): number => document.querySelectorAll('[data-testid="stub-WebView"]').length

beforeEach(() => {
  vi.useFakeTimers()
  setTestViewport(IPHONE_PORTRAIT)
  resetWebViewStub()
  Object.assign(nav, { under: '(tabs)', guarded: false, dispatched: [] })
  setSwitch(true)
})
afterEach(() => {
  cleanup()
  setSwitch(false)
  vi.useRealTimers()
})

describe('the camera page over the ready page', () => {
  it('draws no page of its own, and lets the picture through once it is at rest', async () => {
    await openCamera()
    expect([webViews(), q('ready-view-backdrop') !== null]).toEqual([1, true])
    await answer()
    expect(q('ready-live-view')?.style.opacity).toBe('0')
    await tick(PAGE_SETTLE_FALLBACK_MS)
    expect(q('ready-live-view')?.style.opacity).toBe('1')
    expect(opaqueAroundPlayer()).toEqual([])
  })

  it('leaves the playback bar as it is on a page of its own', async () => {
    setSwitch(false)
    mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
    await tick(PAGE_SETTLE_FALLBACK_MS)
    const usual = playbackBar()
    cleanup()
    resetWebViewStub()
    setSwitch(true)
    await openCamera()
    await answer()
    await tick(PAGE_SETTLE_FALLBACK_MS)
    expect(q('ready-live-view')?.style.opacity).toBe('1')
    expect(playbackBar()).toBe(usual)
  })

  it('goes on in landscape, on the same page', async () => {
    await openCamera()
    await answer()
    await tick(PAGE_SETTLE_FALLBACK_MS)
    await act(async () => setTestViewport(IPHONE_LANDSCAPE))
    expect([webViews(), q('ready-live-view')?.style.opacity]).toEqual([1, '1'])
    expect(opaqueAroundPlayer()).toEqual([])
  })

  it('opens a page of its own when nobody can say where the picture is', async () => {
    const never = vi.spyOn(UIManager, 'measureLayout').mockImplementation(() => undefined)
    await openCamera()
    await answer()
    await tick(PAGE_SETTLE_FALLBACK_MS)
    expect([q('ready-live-view')?.style.opacity, q('ready-view-backdrop') !== null]).toEqual(['0', true])
    await tick(PLACE_GIVE_UP_MS)
    expect([webViews(), q('ready-live-view'), q('ready-view-backdrop')]).toEqual([1, null, null])
    never.mockRestore()
  })

  it('holds the way out until the cover is drawn, then lets it go', async () => {
    await openCamera()
    await answer()
    await tick(PAGE_SETTLE_FALLBACK_MS)
    expect(nav.guarded).toBe(true)
    const action = { type: 'GO_BACK' }
    act(() => nav.onHeld({ data: { action } }))
    expect([nav.guarded, nav.dispatched]).toEqual([false, []])
    await tick(100)
    expect(nav.dispatched).toEqual([action])
    await tick(LEAVING_GIVE_UP_MS)
    expect(nav.guarded).toBe(true)
  })
})

describe('the camera page as it is without it', () => {
  it.each([
    ['the switch is off', false, '(tabs)'],
    ['something else is under the page', true, 'grid/[id]'],
  ])('%s: its own page, its own background, no guard', async (_name, on, under) => {
    nav.under = under
    // A page that waits and is free, whatever the switch says: it must not be asked.
    const asked: string[] = []
    const close = readyView.open()
    act(() => readyView.ownPage()())
    await tick(READY_VIEW_BUILD_DELAY_MS)
    readyView.setSurface({ injectJavaScript: (script) => void asked.push(script) })
    readyView.hear(JSON.stringify({ type: 'pageCamera', request: null, deviceId: null, caps: ['waiting'] }))
    expect(readyView.isFree()).toBe(true)
    setSwitch(on)
    mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
    await tick(PAGE_SETTLE_FALLBACK_MS)
    expect([webViews(), q('ready-view-backdrop'), nav.guarded]).toEqual([1, null, false])
    expect(asked).toEqual([])
    readyView.setSurface(null)
    close()
  })
})

it('only a page straight over the tabs counts', () => {
  const over = (...names: string[]): boolean => isOverTabs({ routes: names.map((name) => ({ name })) })
  expect([over('(tabs)', 'camera/[id]'), over('(tabs)', 'grid/[id]', 'camera/[id]'), over('camera/[id]'), isOverTabs(undefined)]).toEqual([
    true, false, false, false,
  ])
})
