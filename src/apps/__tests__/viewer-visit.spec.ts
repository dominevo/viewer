/**
 * @vitest-environment jsdom
 *
 * A camera page an app opened (planning#1691) is a screen of the Viewer, which a framed app is drawn over: the frame steps
 * aside, still mounted, and is there again when that page is popped.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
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

const { AppFrames } = await import('../AppFrames.js')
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

  it('a camera page nobody visits, or a second one over the first, ends nothing', () => {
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

  it('the camera route is the page that says so', () => {
    const route = readFileSync(resolve(__dirname, '../../../app/(app)/(active-app)/(viewer)/camera/[id].tsx'), 'utf8')
    expect(route).toContain('useViewerVisitPage()')
  })
})
