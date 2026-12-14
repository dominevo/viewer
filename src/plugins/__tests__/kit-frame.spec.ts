/**
 * @vitest-environment jsdom
 *
 * `useKitFrameActive` / `useKitKeepFrame` (host API 9): a plugin knows whether its frame is the app
 * on screen, opts in to being kept, and a kept frame answers no Back.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useKeepAliveStore } from '../../apps/kept-frame-store.js'
import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import { runHostBack } from '../host-back.js'
import { KitFrameContext, useKitFrameActive, useKitKeepFrame } from '../kit-frame.js'
import { useHostBack } from '../kit-host-back.js'

const inFrame = (appId: string | null, visible: boolean) => ({ children }: { readonly children: React.ReactNode }) =>
  React.createElement(KitFrameContext.Provider, { value: { appId, visible } }, children)

afterEach(() => {
  cleanup()
  setTestAppState('active')
  useKeepAliveStore.setState({ optedIn: [] })
})

describe('useKitFrameActive', () => {
  it('is true for the visible frame, false for a kept one, and true outside any frame', () => {
    expect(renderHook(() => useKitFrameActive(), { wrapper: inFrame('p', true) }).result.current).toBe(true)
    expect(renderHook(() => useKitFrameActive(), { wrapper: inFrame('p', false) }).result.current).toBe(false)
    expect(renderHook(() => useKitFrameActive()).result.current).toBe(true)
  })

  it('goes false while the application is in the background, and back', () => {
    const view = renderHook(() => useKitFrameActive(), { wrapper: inFrame('p', true) })
    act(() => emitAppState('background'))
    expect(view.result.current).toBe(false)
    act(() => emitAppState('active'))
    expect(view.result.current).toBe(true)
  })
})

describe('useKitKeepFrame', () => {
  it('registers the frame\'s app and withdraws it on unmount, or when turned off', () => {
    const view = renderHook(({ on }: { on: boolean }) => useKitKeepFrame(on), { wrapper: inFrame('p', true), initialProps: { on: true } })
    expect(useKeepAliveStore.getState().optedIn).toEqual(['p'])
    view.rerender({ on: false })
    expect(useKeepAliveStore.getState().optedIn).toEqual([])
    view.rerender({ on: true })
    view.unmount()
    expect(useKeepAliveStore.getState().optedIn).toEqual([])
  })

  it('does nothing outside a plugin frame', () => {
    renderHook(() => useKitKeepFrame())
    expect(useKeepAliveStore.getState().optedIn).toEqual([])
  })
})

describe('a kept frame takes no Back', () => {
  it('registers useHostBack only while visible', () => {
    renderHook(() => useHostBack(() => true), { wrapper: inFrame('p', false) })
    expect(runHostBack()).toBe(false)
    renderHook(() => useHostBack(() => true), { wrapper: inFrame('p', true) })
    expect(runHostBack()).toBe(true)
  })
})
