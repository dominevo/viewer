/**
 * @vitest-environment jsdom
 *
 * planning#1786: an iOS Modal hidden before it was presented never reports `onDismiss`, so React Native keeps its empty
 * full-screen host view over the app and it takes every touch. `AppModal` drops the host when the dismissal time has passed.
 */
import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { log } from '../../../lib/logger.js'
import { dismissClosedModals, modalSpy, resetModalSpy } from '../../../testing/modal-spy.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { AppModal, MODAL_HOST_DROP_MS } from '../AppModal.js'

vi.mock('../../../lib/logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('react-native', async (importOriginal) =>
  (await import('../../../testing/modal-spy.js')).modalSpyModule(importOriginal),
)

const onDismiss = vi.fn()
const element = (visible: boolean): React.ReactElement =>
  React.createElement(AppModal, { name: 'probe', visible, onDismiss, children: React.createElement('span', null, 'body') })
const host = (): HTMLElement | null => screen.queryByTestId('modal')
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))
const dismissed = (): void => act(dismissClosedModals)

beforeEach(() => {
  vi.useFakeTimers()
  setTestPlatform('ios')
  resetModalSpy()
  onDismiss.mockClear()
  vi.mocked(log.warn).mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AppModal on iOS', () => {
  it('drops the host when iOS never reports the dismissal, says so once, and reports it once', () => {
    const view = render(element(true))
    view.rerender(element(false))
    pass(MODAL_HOST_DROP_MS - 1)
    expect(host()).not.toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
    pass(1)
    expect(host()).toBeNull()
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(vi.mocked(log.warn).mock.calls).toEqual([['ui:modal', 'native host dropped: iOS reported no dismissal', { name: 'probe' }]])
    pass(2 * MODAL_HOST_DROP_MS)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('keeps the host and stays quiet when iOS reports it', () => {
    const view = render(element(true))
    view.rerender(element(false))
    dismissed()
    pass(2 * MODAL_HOST_DROP_MS)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(modalSpy.log).not.toContain('unmount')
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('waits for a dismissal iOS reports late', () => {
    const view = render(element(true))
    view.rerender(element(false))
    pass(MODAL_HOST_DROP_MS - 500)
    dismissed()
    pass(MODAL_HOST_DROP_MS)
    expect(modalSpy.log).not.toContain('unmount')
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('shown again in time, the timer is dropped and the same host goes on', () => {
    const view = render(element(true))
    view.rerender(element(false))
    pass(MODAL_HOST_DROP_MS - 1)
    view.rerender(element(true))
    pass(2 * MODAL_HOST_DROP_MS)
    expect(host()?.getAttribute('data-visible')).toBe('true')
    expect(modalSpy.log).not.toContain('unmount')
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('shown again after the drop, it mounts afresh and closes as before', () => {
    const view = render(element(true))
    view.rerender(element(false))
    pass(MODAL_HOST_DROP_MS)
    view.rerender(element(true))
    expect(host()?.getAttribute('data-visible')).toBe('true')
    view.rerender(element(false))
    expect(host()).not.toBeNull()
    pass(MODAL_HOST_DROP_MS)
    expect(host()).toBeNull()
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })

  it('never drops a host that was never shown', () => {
    render(element(false))
    pass(2 * MODAL_HOST_DROP_MS)
    expect(host()).not.toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
  })
})

describe.each(['android', 'web'] as const)('AppModal on %s', (os) => {
  it('is the plain Modal: nothing dropped, nothing reported of its own', () => {
    setTestPlatform(os)
    const view = render(element(true))
    view.rerender(element(false))
    pass(2 * MODAL_HOST_DROP_MS)
    expect(host()?.getAttribute('data-visible')).toBe('false')
    expect(onDismiss).not.toHaveBeenCalled()
    dismissed()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
