/**
 * @vitest-environment jsdom
 *
 * `useKeptFrame`: the hidden frame is released after ten minutes, on a memory warning, and on a
 * server change — and not before. A frame on screen is never on a timer.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitMemoryWarning } from '../../testing/app-state-control.js'
import { useKeepAliveStore } from '../kept-frame-store.js'
import { KEPT_FRAME_TTL_MS } from '../kept-frame-model.js'
import { useKeptFrame } from '../use-kept-frame.js'

interface Props {
  readonly active: string | null
  readonly session: string | null
}

/** App `a` is open and opted in, then the user leaves it for the Viewer. */
function leaveKeptApp() {
  useKeepAliveStore.setState({ optedIn: ['a'] })
  const view = renderHook((p: Props) => useKeptFrame(p.active, false, p.session), { initialProps: { active: 'a', session: 'hub' } as Props })
  view.rerender({ active: null, session: 'hub' })
  return view
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  useKeepAliveStore.setState({ optedIn: [] })
  vi.useRealTimers()
})

describe('useKeptFrame', () => {
  it('keeps the frame just left, hidden, until the bound', () => {
    const view = leaveKeptApp()
    expect(view.result.current.slot.kept).toBe('a')
    act(() => void vi.advanceTimersByTime(KEPT_FRAME_TTL_MS - 1))
    expect(view.result.current.slot.kept).toBe('a')
  })

  it('releases it after ten minutes hidden', () => {
    const view = leaveKeptApp()
    act(() => void vi.advanceTimersByTime(KEPT_FRAME_TTL_MS))
    expect(view.result.current.slot.kept).toBeNull()
  })

  it('releases it on a memory warning', () => {
    const view = leaveKeptApp()
    act(() => emitMemoryWarning())
    expect(view.result.current.slot.kept).toBeNull()
  })

  it('releases it when the server changes', () => {
    const view = leaveKeptApp()
    view.rerender({ active: null, session: 'other-hub' })
    expect(view.result.current.slot.kept).toBeNull()
  })

  it('starts no timer for a frame that is on screen, and drops the timer when it comes back', () => {
    useKeepAliveStore.setState({ optedIn: ['a'] })
    const view = renderHook((p: Props) => useKeptFrame(p.active, false, p.session), { initialProps: { active: 'a', session: 'hub' } as Props })
    expect(vi.getTimerCount()).toBe(0)
    view.rerender({ active: null, session: 'hub' })
    expect(vi.getTimerCount()).toBe(1)
    view.rerender({ active: 'a', session: 'hub' })
    expect(vi.getTimerCount()).toBe(0)
    expect(view.result.current.slot.kept).toBeNull()
  })
})
