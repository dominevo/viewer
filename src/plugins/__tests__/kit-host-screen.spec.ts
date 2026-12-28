/**
 * @vitest-environment jsdom
 */
import { renderHook } from '@testing-library/react'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const push = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ router: { push } }))
vi.mock('../../screens/settings/PersonalDeviceSection.js', () => ({ PERSONAL_DEVICE_SETUP_ROUTE: '/personal-device-setup' }))

import { useAppStore } from '../../apps/app-store.js'
import { KitFrameContext } from '../kit-frame.js'
import { hostScreenRoute, useKitOpenHostScreen } from '../kit-host-screen.js'

beforeEach(() => {
  push.mockClear()
  useAppStore.setState({ active: { appId: 'media' }, viewerVisit: null })
})

describe('useKitOpenHostScreen', () => {
  it('opens a screen by name', () => {
    const { result } = renderHook(() => useKitOpenHostScreen())
    expect(result.current('personal-device-setup')).toBe(true)
    expect(push).toHaveBeenCalledWith('/personal-device-setup')
  })

  it('never navigates to a name it does not list, a route included', () => {
    const { result } = renderHook(() => useKitOpenHostScreen())
    expect(result.current('/settings')).toBe(false)
    expect(result.current('toString')).toBe(false)
    expect(push).not.toHaveBeenCalled()
    expect(hostScreenRoute('constructor')).toBeNull()
  })
})

describe('from an app drawn over the Viewer', () => {
  let visible = true
  const wrapper = ({ children }: { readonly children: React.ReactNode }): React.ReactElement => React.createElement(KitFrameContext.Provider, { value: { appId: 'media', visible } }, children)
  beforeEach(() => {
    visible = true
  })

  it('the app steps aside for the screen it opened', () => {
    const { result } = renderHook(() => useKitOpenHostScreen(), { wrapper })
    push.mockImplementationOnce(() => expect(useAppStore.getState().viewerVisit?.appId).toBe('media'))
    expect(result.current('personal-device-setup')).toBe(true)
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('begins no visit for a name it does not know', () => {
    const { result } = renderHook(() => useKitOpenHostScreen(), { wrapper })
    expect(result.current('/settings')).toBe(false)
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })

  it('an app that is not on screen opens nothing, also with a function it kept from when it was', () => {
    const { result, rerender } = renderHook(() => useKitOpenHostScreen(), { wrapper })
    const kept = result.current
    visible = false
    rerender()
    expect([kept('personal-device-setup'), result.current('personal-device-setup')]).toEqual([false, false])
    expect(push).not.toHaveBeenCalled()
    expect(useAppStore.getState().viewerVisit).toBeNull()
  })
})
