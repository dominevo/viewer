/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { useDesktopShellVersion } from '../use-desktop-shell-version.js'

const GLOBAL = 'dominevoDesktop'

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, GLOBAL)
})

const base = { prepareHub: () => undefined, openAuthSession: () => undefined }

describe('useDesktopShellVersion', () => {
  it('is null outside the desktop shell', () => {
    const { result } = renderHook(() => useDesktopShellVersion())
    expect(result.current).toBeNull()
  })

  it('shows the version an api-3 shell reports', async () => {
    Reflect.set(window, GLOBAL, { ...base, appVersion: () => Promise.resolve(' 1.4.2 ') })
    const { result } = renderHook(() => useDesktopShellVersion())
    await waitFor(() => expect(result.current).toBe('1.4.2'))
  })

  it('stays null on an older shell without appVersion, an empty answer or a rejection', async () => {
    Reflect.set(window, GLOBAL, base)
    expect(renderHook(() => useDesktopShellVersion()).result.current).toBeNull()
    Reflect.set(window, GLOBAL, { ...base, appVersion: () => Promise.resolve('') })
    const empty = renderHook(() => useDesktopShellVersion())
    Reflect.set(window, GLOBAL, { ...base, appVersion: () => Promise.reject(new Error('x')) })
    const rejected = renderHook(() => useDesktopShellVersion())
    await new Promise((r) => setTimeout(r, 20))
    expect(empty.result.current).toBeNull()
    expect(rejected.result.current).toBeNull()
  })
})
