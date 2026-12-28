/**
 * @vitest-environment jsdom
 *
 * A camera page an app opened (planning#1691) is a screen of the Viewer, which a framed app is drawn over: the frame steps
 * aside, still mounted, and is there again when that page is popped.
 */
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import React from 'react'
import { BaseNavigationContainer, createNavigationContainerRef, createNavigatorFactory, useNavigationBuilder } from '@react-navigation/core'
import { StackActions, StackRouter, type ParamListBase } from '@react-navigation/routers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls, setTestPathname, setTestSearchParams } from '../../testing/native-stubs/expo-router.js'
import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import { useAppStore } from '../app-store.js'

const decl = (id: string, entry: Record<string, unknown>): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: `test.app.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'x' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const catalog: AppCatalog = {
  status: 'answered',
  apps: parseAppInfos([
    decl('viewer', { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }),
    decl('media', { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version: '1' }),
  ]) ?? [],
}
vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ server: null, sessionToken: null }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog, refetch: () => undefined }) }))
const tally = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }))
vi.mock('../../plugins/PluginAppFrame.js', async () => {
  const { createElement, useEffect } = await import('react')
  return {
    PluginAppFrame: ({ visible }: { visible?: boolean }) => {
      useEffect(() => {
        tally.mounts += 1
        return () => void (tally.unmounts += 1)
      }, [])
      return createElement('div', { 'data-testid': 'plugin-body', 'data-visible': String(visible) })
    },
  }
})

vi.mock('../../screens/CameraDetailScreen', async () => {
  const { createElement } = await import('react')
  return { CameraDetailScreen: ({ deviceId, seekIsCarried }: { deviceId: number; seekIsCarried?: boolean }) => createElement('div', { 'data-testid': 'camera-screen', 'data-carried': String(seekIsCarried) }, String(deviceId)) }
})

vi.mock('../../screens/personal-device/PersonalDeviceSetupScreen', () => ({ PersonalDeviceSetupScreen: () => null }))
vi.mock('../../screens/NotificationsPermissionScreen', () => ({ NotificationsPermissionScreen: () => null }))

const { AppFrames } = await import('../AppFrames.js')
const { BottomNavBar } = await import('../../navigation/BottomNavBar.js')
const { default: CameraDetailRoute } = await import('../../../app/(app)/(active-app)/(viewer)/camera/[id]')
const { default: PersonalDeviceSetupRoute } = await import('../../../app/(app)/(active-app)/(viewer)/personal-device-setup')
const { default: NotificationsPermissionRoute } = await import('../../../app/(app)/(active-app)/(viewer)/notifications-permission')
const { useActiveWebApp, useShellActions } = await import('../use-shell.js')
const { useViewerVisitPage } = await import('../use-viewer-visit.js')

beforeEach(() => {
  tally.mounts = 0
  tally.unmounts = 0
  resetRouterStub()
  setTestPathname('/cameras')
  useAppStore.setState({ active: { appId: 'media' }, viewerVisit: null })
})
afterEach(cleanup)

const store = () => useAppStore.getState()
const layer = (view: ReturnType<typeof mountScreen>): Promise<HTMLElement> => view.findByTestId('app-host-plugin')
const isDrawn = (el: HTMLElement): boolean => getComputedStyle(el).display !== 'none'

describe('a camera page opened by a framed app', () => {
  it('the frame stays until that page is up, steps aside while it is, and is the same frame afterwards', async () => {
    const view = mountScreen(React.createElement(AppFrames), { pathname: '/cameras' })
    expect(isDrawn(await layer(view))).toBe(true)
    act(() => store().beginViewerVisit('media'))
    expect(isDrawn(await layer(view))).toBe(true)

    const page = renderHook(() => useViewerVisitPage())
    expect(isDrawn(await layer(view))).toBe(false)
    expect(view.getByTestId('plugin-body').getAttribute('data-visible')).toBe('false')
    expect(store().active.appId).toBe('media')

    page.unmount()
    expect(isDrawn(await layer(view))).toBe(true)
    expect(view.getByTestId('plugin-body').getAttribute('data-visible')).toBe('true')
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })
  })

  it('a camera page nobody visits ends nothing; one opened over another belongs to the visit until both are gone', async () => {
    mountScreen(React.createElement(AppFrames), { pathname: '/cameras' })
    const plain = renderHook(() => useViewerVisitPage())
    act(() => store().beginViewerVisit('media'))
    const first = renderHook(() => useViewerVisitPage())
    const second = renderHook(() => useViewerVisitPage())
    second.unmount()
    plain.unmount()
    expect(store().viewerVisit).not.toBeNull()
    first.unmount()
    expect(store().viewerVisit).toBeNull()
  })

  it.each([
    ['the phone\'s registration', PersonalDeviceSetupRoute],
    ['the notifications permission', NotificationsPermissionRoute],
  ])('%s is seen when an app opens it, and the app is back after it', async (_name, Route) => {
    const view = mountScreen(React.createElement(AppFrames), { pathname: '/cameras' })
    act(() => store().beginViewerVisit('media'))
    const page = render(React.createElement(Route))
    expect(isDrawn(await layer(view))).toBe(false)
    page.unmount()
    expect(isDrawn(await layer(view))).toBe(true)
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })
  })

  it('the bar of the app is not drawn over the camera', () => {
    const { result } = renderHook(() => useActiveWebApp())
    expect(result.current?.title).toBe('media')
    act(() => store().beginViewerVisit('media'))
    renderHook(() => useViewerVisitPage())
    expect(result.current).toBeNull()
  })

  it('the app\'s own tile closes the page; the Viewer\'s tile keeps it and leaves the app', () => {
    setTestPathname('/camera/7')
    act(() => store().beginViewerVisit('media'))
    renderHook(() => useViewerVisitPage())
    const { result } = renderHook(() => useShellActions())
    act(() => result.current.goApp('media'))
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['dismissTo', '/cameras']])
    expect(store().viewerVisit).toBeNull()

    act(() => store().beginViewerVisit('media'))
    renderHook(() => useViewerVisitPage())
    act(() => result.current.goApp('viewer'))
    expect(store().active.appId).toBeNull()
    expect(store().viewerVisit).toBeNull()
    expect(routerCalls()).toHaveLength(1)
  })

  it('a tab pressed from there, or from a device page over it, leaves the app: it does not come back over the tab', async () => {
    const view = mountScreen(React.createElement(React.Fragment, null, React.createElement(AppFrames), React.createElement(BottomNavBar, { pathname: '/device/12', insetBottom: 0 })), { pathname: '/device/12' })
    await layer(view)
    act(() => store().beginViewerVisit('media'))
    const page = renderHook(() => useViewerVisitPage())
    act(() => void fireEvent.click(view.getAllByText('Wall')[0] ?? view.container))
    page.unmount()
    expect(store().active.appId).toBeNull()
    expect(view.queryByTestId('app-host-plugin')).toBeNull()
    expect(routerCalls().at(-1)).toMatchObject({ kind: 'dismissTo', target: '/wall' })
  })
})

describe('over the real stack', () => {
  const nav = createNavigationContainerRef<ParamListBase>()
  function Stack({ children }: { readonly children: React.ReactNode }): React.ReactElement {
    const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children })
    return React.createElement(NavigationContent, null, ...state.routes.map((route) => React.createElement(React.Fragment, { key: route.key }, descriptors[route.key]?.render())))
  }
  const Tabs = (): null => null
  const Camera = ({ route }: { readonly route: { readonly params?: object } }): React.ReactElement => {
    setTestSearchParams(Object.fromEntries(Object.entries(route.params ?? {}).map(([k, v]) => [k, String(v)])))
    return React.createElement(CameraDetailRoute)
  }
  const { Navigator, Screen } = createNavigatorFactory(Stack)()

  it('another camera REPLACES the page and the app stays aside; Back shows the app', async () => {
    const view = mountScreen(
      React.createElement(React.Fragment, null,
        React.createElement(BaseNavigationContainer, { ref: nav, children: React.createElement(Navigator, null, React.createElement(Screen, { name: 'tabs', component: Tabs }), React.createElement(Screen, { name: 'camera', component: Camera })) }),
        React.createElement(AppFrames)),
      { pathname: '/cameras' },
    )
    expect(isDrawn(await layer(view))).toBe(true)
    act(() => {
      store().beginViewerVisit('media')
      nav.dispatch(StackActions.push('camera', { id: '7' }))
    })
    expect(view.getByTestId('camera-screen').textContent).toBe('7')
    expect(isDrawn(await layer(view))).toBe(false)

    const shownWhile: boolean[] = []
    const stop = useAppStore.subscribe(() => shownWhile.push(store().viewerVisit === null))
    act(() => nav.dispatch(StackActions.replace('camera', { id: '8' })))
    stop()
    expect(view.getByTestId('camera-screen').textContent).toBe('8')
    expect(isDrawn(await layer(view))).toBe(false)
    expect(shownWhile).not.toContain(true)
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })

    act(() => nav.dispatch(StackActions.pop()))
    expect(view.queryByTestId('camera-screen')).toBeNull()
    expect(isDrawn(await layer(view))).toBe(true)
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })
  })

  it('the route says whether its instant was asked for or carried from another camera', () => {
    for (const [params, carried] of [[{ id: '7', at: '1763000000000' }, 'false'], [{ id: '7', at: '1763000000000', carried: '1' }, 'true']] as const) {
      const view = mountScreen(React.createElement(CameraDetailRoute), { pathname: '/camera/7', params })
      expect(view.getByTestId('camera-screen').getAttribute('data-carried')).toBe(carried)
      cleanup()
    }
  })
})
