/**
 * @vitest-environment jsdom
 *
 * The Viewer after a restart opens on the entry of its bottom bar the person left (planning#1685).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { useLastCameraStore } from '../../store/last-camera-store.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { APP_PLACES_STORAGE_KEY, placeMemory } from '../place-memory.js'
import { launchSection, viewerHome, viewerSectionAt } from '../viewer-section.js'

const env = vi.hoisted(() => ({ token: '' }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: { id: 'hub-a' }, sessionToken: env.token }) }))

import { useViewerSection, type ViewerSectionInput } from '../use-viewer-section.js'

const KEY = scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a')
let signIns = 0
const stored = (section: string): Promise<void> => AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'person-a', sections: { viewer: { path: section, tries: 0, at: 1 } } }))
const remembered = () => placeMemory.session('hub-a', env.token)?.viewer().recall()
const replaced = () => routerCalls().filter((c) => c.kind === 'replace').map((c) => c.target)
const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
const VIEWER: ViewerSectionInput = { noNativeApp: true, covered: false }

async function launch(input: ViewerSectionInput = VIEWER) {
  const view = renderHook((props: ViewerSectionInput) => useViewerSection(props), { initialProps: input })
  await settle()
  const go = async (pathname: string, props: ViewerSectionInput = input): Promise<void> => {
    setTestPathname(pathname)
    view.rerender(props)
    await settle()
  }
  return { go }
}

beforeEach(async () => {
  resetRouterStub()
  setAdminFrameForTest(false)
  await placeMemory.forget('hub-a')
  await AsyncStorage.clear()
  signIns += 1
  env.token = `h.${Buffer.from(JSON.stringify({ userId: 'person-a', n: signIns })).toString('base64')}.s`
  useLastCameraStore.setState({ launch: 'none' })
  setTestPathname('/cameras')
})
afterEach(() => {
  cleanup()
  setAdminFrameForTest(null)
})

describe('the section the Viewer opens on', () => {
  it('is an entry of the bar, never a page above it', () => {
    expect(['/events', '/wall/', '/settings?x=1'].map(viewerSectionAt)).toEqual(['/events', '/wall', '/settings'])
    expect(['/camera/7', '/grid/3', '/settings/alarm', '/media', '/notifications', '/'].map(viewerSectionAt)).toEqual([null, null, null, null, null, null])
    expect([null, '/gone', '/camera/7', '/wall'].map(viewerHome)).toEqual(['/cameras', '/cameras', '/cameras', '/wall'])
  })

  it('waits for whatever may still win', () => {
    const input = { pathname: '/cameras', ready: true, noNativeApp: true, covered: false, lastCamera: 'none' as const, home: () => '/wall' }
    expect(launchSection(input)).toEqual({ kind: 'open', route: '/wall' })
    for (const wait of [{ ready: false }, { noNativeApp: false }, { covered: true }, { lastCamera: 'pending' as const }]) expect(launchSection({ ...input, ...wait })).toEqual({ kind: 'wait' })
    expect(launchSection({ ...input, lastCamera: 'reopened' })).toEqual({ kind: 'stay' })
    expect(launchSection({ ...input, ready: false, pathname: '/camera/7' })).toEqual({ kind: 'stay' })
  })
})

describe('a launch', () => {
  it('opens the stored section once, and follows the person from there', async () => {
    await stored('/events')
    const { go } = await launch()
    expect(replaced()).toEqual(['/events'])
    expect(remembered()).toBe('/events')
    await go('/events')
    await go('/wall')
    await go('/camera/7')
    expect(remembered()).toBe('/wall')
    await go('/cameras')
    expect(remembered()).toBe('/cameras')
    expect(replaced()).toEqual(['/events'])
  })

  it('a link wins, and a page above the bar changes nothing', async () => {
    await stored('/events')
    setTestPathname('/camera/7')
    await launch()
    expect(replaced()).toEqual([])
    expect(remembered()).toBe('/events')
  })

  it('the last camera wins, and is waited for', async () => {
    await stored('/events')
    useLastCameraStore.setState({ launch: 'pending' })
    await launch()
    expect(replaced()).toEqual([])
    act(() => useLastCameraStore.setState({ launch: 'reopened' }))
    await settle()
    expect(replaced()).toEqual([])
  })

  it('under a framed app nothing moves or is written until the person comes back to the Viewer', async () => {
    await stored('/events')
    const { go } = await launch({ noNativeApp: true, covered: true })
    expect(replaced()).toEqual([])
    expect(remembered()).toBe('/events')
    await go('/cameras', VIEWER)
    expect(replaced()).toEqual(['/events'])
  })

  it('a section that keeps taking the app down is dropped', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'person-a', sections: { viewer: { path: '/events', tries: 2, at: 1 } } }))
    await launch()
    expect(replaced()).toEqual([])
  })

  it('the cameras framed by the admin UI are left alone', async () => {
    await stored('/events')
    setAdminFrameForTest(true)
    const { go } = await launch()
    await go('/wall')
    expect(replaced()).toEqual([])
    expect(await AsyncStorage.getItem(KEY)).toContain('/events')
  })
})
