/**
 * @vitest-environment jsdom
 *
 * The Wall TAB hides the status bar through the screen UIKit asks (planning#1318).
 *
 * With view-controller-based appearance (iOS 27 no-ops the app-level setters,
 * planning#805) the bar is decided by the top react-native-screens screen: for a
 * wall in the Wall tab that is the viewer stack's `(tabs)` route — the headless
 * tab navigator maps no status-bar option. A full-screen wall in the tab stated
 * nothing there, so iPad landscape kept the bar. The hook must state it on the
 * PARENT route (the viewer stack's), and give it back when the wall stops being
 * the visible full-screen surface or unmounts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const { tabsRouteSetOptions, ownSetOptions, tabRoute } = vi.hoisted(() => {
  const tabsRouteSetOptions = vi.fn()
  const ownSetOptions = vi.fn()
  const tabsRoute = { setOptions: tabsRouteSetOptions }
  // One navigation object across renders, as react-navigation caches it.
  return { tabsRouteSetOptions, ownSetOptions, tabRoute: { setOptions: ownSetOptions, getParent: () => tabsRoute } }
})
vi.mock('expo-router', () => ({ useNavigation: () => tabRoute }))

import { useWallTabStatusBar } from '../use-wall-tab-status-bar.js'
import { WALL_STATUS_BAR } from '../../app/status-bar-options.js'

const SHOWN_DARK_THEME = { statusBarHidden: false, statusBarStyle: 'light', statusBarAnimation: 'none' }

beforeEach(() => {
  tabsRouteSetOptions.mockClear()
  ownSetOptions.mockClear()
})

describe('useWallTabStatusBar', () => {
  it('a full-screen wall in the tab hides the bar on the viewer stack route, not on the tab route', () => {
    renderHook(() => useWallTabStatusBar({ hostedByTab: true, hidden: true, mode: 'dark' }))
    expect(tabsRouteSetOptions).toHaveBeenLastCalledWith(WALL_STATUS_BAR)
    expect(ownSetOptions).not.toHaveBeenCalled()
  })

  it('gives the bar back when full screen ends, and on unmount', () => {
    const { rerender, unmount } = renderHook((p: { hidden: boolean }) =>
      useWallTabStatusBar({ hostedByTab: true, hidden: p.hidden, mode: 'dark' }), { initialProps: { hidden: true } })
    rerender({ hidden: false })
    expect(tabsRouteSetOptions).toHaveBeenLastCalledWith(SHOWN_DARK_THEME)
    rerender({ hidden: true })
    expect(tabsRouteSetOptions).toHaveBeenLastCalledWith(WALL_STATUS_BAR)
    unmount()
    expect(tabsRouteSetOptions).toHaveBeenLastCalledWith(SHOWN_DARK_THEME)
  })

  it('a pushed wall states its own route options and leaves the parent alone', () => {
    renderHook(() => useWallTabStatusBar({ hostedByTab: false, hidden: true, mode: 'dark' }))
    expect(tabsRouteSetOptions).not.toHaveBeenCalled()
  })
})
