/**
 * @vitest-environment jsdom
 *
 * planning#1379: the first-connect card must CLOSE (visible=false) when the hub connects, never be
 * unmounted while visible — a visible native Modal torn out of the tree during a cold-start
 * navigation can leave an invisible window over the app on iOS.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'

import { ThemeProvider } from '../../theme/theme-provider.js'

const conn = vi.hoisted(() => ({ state: 'connecting' as 'connecting' | 'connected' }))
const sheet = vi.hoisted(() => ({ visible: [] as boolean[] }))

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ controller: { retryNow: () => undefined }, state: conn.state, startingUp: false }),
}))
vi.mock('../../app/ServerProvider.js', () => ({
  useServer: () => ({ server: { id: 'a', label: 'Home hub', serverUrl: 'http://hub.test' } }),
}))
vi.mock('../ui/SheetModal.js', () => ({
  SheetModal: (props: { visible: boolean }) => {
    sheet.visible.push(props.visible)
    return null
  },
}))

const { FirstConnectOverlay } = await import('../FirstConnectOverlay.js')

const tree = (): React.ReactElement => React.createElement(ThemeProvider, null, React.createElement(FirstConnectOverlay))

beforeEach(() => {
  vi.useFakeTimers()
  conn.state = 'connecting'
  sheet.visible = []
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('FirstConnectOverlay close', () => {
  it('hands the card a visible=false render on connect instead of unmounting it', () => {
    const { rerender } = render(tree())
    act(() => void vi.advanceTimersByTime(1_000))
    expect(sheet.visible.at(-1)).toBe(true)
    conn.state = 'connected'
    act(() => rerender(tree()))
    expect(sheet.visible.at(-1)).toBe(false)
  })

  it('never reopens on a later flap', () => {
    const { rerender } = render(tree())
    act(() => void vi.advanceTimersByTime(1_000))
    conn.state = 'connected'
    act(() => rerender(tree()))
    conn.state = 'connecting'
    act(() => rerender(tree()))
    act(() => void vi.advanceTimersByTime(30_000))
    expect(sheet.visible.at(-1)).toBe(false)
  })
})
