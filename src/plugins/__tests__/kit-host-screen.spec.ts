/**
 * @vitest-environment jsdom
 */
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const push = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ router: { push } }))
vi.mock('../../screens/settings/PersonalDeviceSection.js', () => ({ PERSONAL_DEVICE_SETUP_ROUTE: '/personal-device-setup' }))

import { hostScreenRoute, useKitOpenHostScreen } from '../kit-host-screen.js'

beforeEach(() => push.mockClear())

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
