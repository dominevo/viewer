/**
 * @vitest-environment jsdom
 *
 * HomeBar, mounted: the avatar opens the shell sheet, the bell is the element the
 * navigator wraps in its notifications trigger, the wide title names `/` as
 * Cameras, and the bar clears a side notch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../../apps/app-store.js'
import { HomeBar } from '../HomeBar.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const wrapped: string[] = []
const wrapBell = (children: React.ReactElement): React.JSX.Element => {
  wrapped.push(String((children.props as { testID?: string }).testID))
  return React.createElement(React.Fragment, null, children)
}

beforeEach(() => {
  wrapped.length = 0
  useAppStore.getState().closeShellSheet()
})
afterEach(cleanup)

describe('HomeBar', () => {
  it('opens the shell sheet from the avatar (phone)', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/cameras', wrapBell }))
    expect(useAppStore.getState().shellSheet).toBeNull()
    fireEvent.click(view.getByTestId('shell-avatar-button'))
    expect(useAppStore.getState().shellSheet).toBe('full')
  })

  it('hands the bell to the navigator wrapper, which routes it to notifications', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/cameras', wrapBell }))
    expect(view.getByTestId('home-bar-bell')).toBeTruthy()
    expect(wrapped).toEqual(['home-bar-bell'])
  })

  it('names the phone bar after the tab, so the bar is the tab\'s only header (#707)', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/grids', wrapBell }))
    expect(view.getByTestId('home-bar').textContent).toContain('Grids')
  })

  it('the wide bar carries no avatar: the rail owns the account', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'wide', pathname: '/', wrapBell }))
    expect(view.queryByTestId('shell-avatar-button')).toBeNull()
  })

  it('has no search in the shell', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/cameras', wrapBell }))
    expect(view.queryByTestId('home-bar-search')).toBeNull()
  })

  it('names the wide bar after Cameras on the index route', () => {
    const view = mountScreen(React.createElement(HomeBar, { variant: 'wide', pathname: '/', wrapBell }))
    expect(view.getByTestId('home-bar').textContent).toContain('Cameras')
  })
})

describe('notifications has one entry (#883)', () => {
  it('the bottom bar items exclude notifications, the route stays registered', async () => {
    const nav = await import('../nav-items.js')
    expect(nav.navItems.map((i) => i.name)).not.toContain('notifications')
    expect(nav.routeItems.map((i) => i.name)).toContain('notifications')
  })

  it('the bell is active only while /notifications is on screen', () => {
    const on = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/notifications', wrapBell }))
    expect(on.getByTestId('home-bar-bell').className).toContain('r-backgroundColor')
    cleanup()
    const off = mountScreen(React.createElement(HomeBar, { variant: 'phone', pathname: '/cameras', wrapBell }))
    expect(off.getByTestId('home-bar-bell').className).not.toContain('r-backgroundColor')
  })
})
