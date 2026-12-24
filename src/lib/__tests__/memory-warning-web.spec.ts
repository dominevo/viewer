// @vitest-environment jsdom
/**
 * On the web the platform answers `addEventListener('memoryWarning', …)` with nothing. Every component that listens for
 * low memory must still unmount: `.remove()` on that nothing took the whole shell down on reload.
 */
import React from 'react'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useKeepAliveStore } from '../../apps/kept-frame-store.js'
import { useKeptFrame } from '../../apps/use-kept-frame.js'
import { AppPhaseTracer } from '../../connection/AppPhaseTracer.js'
import { useDropHiddenDocument } from '../../device-embed/use-hidden-device-document.js'
import { emitMemoryWarning } from '../../testing/app-state-control.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { subscribeMemoryWarning } from '../memory-warning.js'

const { controller } = vi.hoisted(() => ({
  controller: { suspendForBackground: vi.fn(), handleForeground: vi.fn(async () => 'resumed'), isSuspended: vi.fn(() => false) },
}))
vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ controller, state: 'connected', startingUp: false }),
}))

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('low memory on the web', () => {
  it('the phase tracer unmounts', () => {
    const { unmount } = render(React.createElement(AppPhaseTracer))
    expect(() => unmount()).not.toThrow()
  })

  it('a kept app frame is let go', () => {
    useKeepAliveStore.setState({ optedIn: ['app-a'] })
    const { result, rerender, unmount } = renderHook(({ id }: { id: string | null }) => useKeptFrame(id, false, 'hub'), {
      initialProps: { id: 'app-a' as string | null },
    })
    rerender({ id: null })
    expect(result.current.slot.kept).not.toBeNull()
    expect(() => unmount()).not.toThrow()
  })

  it('a hidden device document unmounts', () => {
    const { unmount } = renderHook(() => useDropHiddenDocument(true, () => undefined))
    expect(() => unmount()).not.toThrow()
  })
})

describe('low memory on a phone', () => {
  it('is heard until the caller stops listening', () => {
    setTestPlatform('ios')
    const heard = vi.fn()
    const stop = subscribeMemoryWarning(heard)
    act(() => emitMemoryWarning())
    stop()
    act(() => emitMemoryWarning())
    expect(heard).toHaveBeenCalledTimes(1)
  })
})
