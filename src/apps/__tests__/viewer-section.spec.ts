/**
 * @vitest-environment jsdom
 *
 * The Viewer after a restart opens on the page the person left (planning#1685, #1821).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import React from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { scopedStorageKey } from '../../store/server-scope.js'
import { APP_PLACES_STORAGE_KEY, placeMemory } from '../place-memory.js'
import { forgetCamerasAsked, noteLinkOpened, noteTouch } from '../launch-acts.js'
import { systemLinkRoute } from '../incoming-link.js'
import { setViewerTrial } from '../viewer-trial.js'
import { launchSection, viewerHome, viewerPlaceAt, viewerSectionAt } from '../viewer-section.js'

const env = vi.hoisted(() => ({ token: '' }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: { id: 'hub-a' }, sessionToken: env.token }) }))

import { RootErrorBoundary } from '../../app/RootErrorBoundary.js'
import { useViewerSection, type ViewerSectionInput } from '../use-viewer-section.js'

const KEY = scopedStorageKey(APP_PLACES_STORAGE_KEY, 'hub-a')
let signIns = 0
const stored = (section: string): Promise<void> => AsyncStorage.setItem(KEY, JSON.stringify({ userId: 'person-a', sections: { viewer: { path: section, tries: 0, at: 1 } } }))
const remembered = () => placeMemory.session('hub-a', env.token)?.viewer().recall()
const replaced = () => routerCalls().filter((c) => c.kind === 'replace').map((c) => c.target)
const pause = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
/** Twice: `act` renders what the read brought only when it ends, and the launch decides after that render. */
const settle = async (): Promise<void> => {
  await pause(5)
  await pause(5)
}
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
  setTestPathname('/cameras')
  forgetCamerasAsked()
  setViewerTrial(null)
})
afterEach(() => {
  cleanup()
  setAdminFrameForTest(null)
})

describe('the section the Viewer opens on', () => {
  it('is an entry of the bar, never a page above it', () => {
    expect(['/events', '/wall/', '/alerts', '/settings?x=1'].map(viewerSectionAt)).toEqual(['/events', '/wall', '/alerts', '/settings'])
    expect(['/camera/7', '/grid/3', '/settings/alarm', '/media', '/notifications', '/'].map(viewerSectionAt)).toEqual([null, null, null, null, null, null])
    expect([null, '/gone', '/camera/7', '/wall'].map(viewerHome)).toEqual(['/cameras', '/cameras', '/camera/7', '/wall'])
  })

  it('or a camera, or a saved grid; not an editor, nor a grid made on the spot', () => {
    expect(['/camera/7', '/grid/g1/', '/events'].map(viewerPlaceAt)).toEqual(['/camera/7', '/grid/g1', '/events'])
    expect(['/camera/abc', '/grid/g1/edit', '/grid/adhoc', '/rule/new', '/share', '/media'].map(viewerPlaceAt)).toEqual([null, null, null, null, null, null])
  })

  it('waits for whatever may still win', () => {
    const input = { pathname: '/cameras', taken: false, ready: true, noNativeApp: true, covered: false, home: () => '/wall' }
    expect(launchSection(input)).toEqual({ kind: 'open', route: '/wall' })
    for (const wait of [{ ready: false }, { noNativeApp: false }, { covered: true }]) expect(launchSection({ ...input, ...wait })).toEqual({ kind: 'wait' })
    expect(launchSection({ ...input, ready: false, taken: true })).toEqual({ kind: 'stay' })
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
    await go('/rule/new')
    expect(remembered()).toBe('/wall')
    await go('/camera/7')
    expect(remembered()).toBe('/camera/7')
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

  it.each(['/camera/7', '/grid/g1'])('opens %s over the list, where Back finds it', async (place) => {
    await stored(place)
    await launch()
    expect(routerCalls()).toEqual([{ kind: 'push', target: place }])
  })

  it('a camera left by Back is over: the next launch starts on the list', async () => {
    await stored('/camera/7')
    const { go } = await launch()
    await go('/camera/7')
    await go('/cameras')
    expect(remembered()).toBe('/cameras')
  })

  it('no camera opens behind another app, until the person comes back to the Viewer', async () => {
    await stored('/camera/7')
    const { go } = await launch({ noNativeApp: true, covered: true })
    expect(routerCalls()).toEqual([])
    expect(remembered()).toBe('/camera/7')
    await go('/cameras', VIEWER)
    expect(routerCalls()).toEqual([{ kind: 'push', target: '/camera/7' }])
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

describe('an app opened over a camera', () => {
  it('leaves the camera remembered, also when its page is closed under the app and the app is left', async () => {
    await stored('/camera/7')
    const { go } = await launch()
    await go('/camera/7')
    await go('/camera/7', { noNativeApp: true, covered: true })
    await go('/cameras', { noNativeApp: true, covered: true })
    await go('/cameras', VIEWER)
    expect(remembered()).toBe('/camera/7')
    await go('/wall')
    await go('/cameras')
    expect(remembered()).toBe('/cameras')
  })
})

describe('the cameras asked for', () => {
  it('by the home of a widget stay, once: the next launch opens the section again', async () => {
    await stored('/events')
    expect(systemLinkRoute('dominevo://home')).toBe('/cameras')
    await launch()
    expect(replaced()).toEqual([])
    expect(remembered()).toBe('/events')
    cleanup()
    await launch()
    expect(replaced()).toEqual(['/events'])
  })
})

describe('a decision that comes late', () => {
  const late = async (act_: () => void) => {
    await stored('/events')
    const { go } = await launch({ noNativeApp: false, covered: false })
    act_()
    await go('/cameras', VIEWER)
  }

  it('moves a person who did nothing', async () => {
    await late(() => undefined)
    expect(replaced()).toEqual(['/events'])
  })
  it.each([
    ['touched', noteTouch],
    ['turned the wheel', () => window.dispatchEvent(new Event('wheel'))],
    ['used a key', () => window.dispatchEvent(new Event('keydown'))],
    ['opened a link', noteLinkOpened],
  ])('never one who %s', async (_what, did) => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('web')
    await late(did)
    expect(replaced()).toEqual([])
    expect(remembered()).toBe('/events')
    vi.restoreAllMocks()
  })

  it('a touch in the app that covered the Viewer is no touch of the Viewer', async () => {
    await stored('/events')
    const { go } = await launch({ noNativeApp: true, covered: true })
    noteTouch()
    await go('/cameras', VIEWER)
    expect(replaced()).toEqual(['/events'])
  })

  it('never replaces the page another effect of the same commit is opening', async () => {
    await stored('/events')
    const view = renderHook((props: ViewerSectionInput) => useViewerSection(props), { initialProps: { noNativeApp: false, covered: false } })
    await settle()
    view.rerender(VIEWER)
    setTestPathname('/camera/7')
    view.rerender(VIEWER)
    await settle()
    expect(replaced()).toEqual([])
  })
})

describe('a disk slower than the launch', () => {
  it('is not written over by where the launch starts', async () => {
    await stored('/events')
    const read = AsyncStorage.getItem.bind(AsyncStorage)
    const slow = vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 700))
      return read(key)
    })
    const { go } = await launch()
    await pause(900)
    await settle()
    slow.mockRestore()
    await placeMemory.flush()
    expect(await AsyncStorage.getItem(KEY)).toContain('/events')
    await go('/wall')
    await go('/cameras')
    expect(remembered()).toBe('/cameras')
  })
})

describe('a section that crashes', () => {
  /** The app under its last stop: the Viewer's hook, and the section the route is on. */
  let route = '/cameras'
  function App(): React.JSX.Element {
    useViewerSection(VIEWER)
    return React.createElement(Page, { at: route })
  }
  function Page({ at }: { readonly at: string }): React.JSX.Element {
    if (at === '/events') throw new Error('events cannot be drawn')
    return React.createElement('div', { 'data-testid': 'page' }, at)
  }
  /** One run of the app: it starts at the cameras and is taken where the launch says. */
  async function run() {
    resetRouterStub()
    setTestPathname('/cameras')
    route = '/cameras'
    // A process that ended says nothing to the next one.
    setViewerTrial(null)
    const tree = (): React.JSX.Element => React.createElement(RootErrorBoundary, null, React.createElement(App))
    const view = render(tree())
    await settle()
    // The router draws the section after the launch asked for it, so the hook has rendered and run its effects by then.
    route = String(replaced().at(-1) ?? '/cameras')
    setTestPathname(route)
    view.rerender(tree())
    await settle()
    return view
  }
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))
  afterEach(() => void vi.restoreAllMocks())

  it('is opened by two launches, and the third starts on the cameras', async () => {
    await stored('/events')
    for (const crashes of [true, true, false]) {
      const view = await run()
      expect(replaced()).toEqual(crashes ? ['/events'] : [])
      expect(screen.queryByTestId('page') === null).toBe(crashes)
      view.unmount()
    }
  })

  it('Retry leaves it at once', async () => {
    await stored('/events')
    await run()
    route = '/cameras'
    setTestPathname(route)
    fireEvent.click(screen.getByText(/retry/i))
    await settle()
    expect(replaced()).toEqual(['/events', '/cameras'])
    expect(screen.getByTestId('page').textContent).toBe('/cameras')
    expect(remembered()).toBeNull()
  })
})
