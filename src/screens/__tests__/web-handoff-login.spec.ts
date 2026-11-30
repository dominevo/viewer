/**
 * @vitest-environment jsdom
 *
 * On a viewer served from another origin than the hub (the hosted PWA), the
 * login asks for the hub URL only and signs in on the hub's own domain.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { LoginScreen, type LoginScreenProps } from '../LoginScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

async function mountLogin(url: string): Promise<void> {
  const Login = (): React.ReactElement => LoginScreen({ initialServerUrl: url } satisfies LoginScreenProps)
  mountScreen(React.createElement(Login), { pathname: '/' })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(async () => {
  await AsyncStorage.clear()
  setTestPlatform('web')
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('login on a foreign web origin', () => {
  it('shows the hub URL and one hub button, no password fields', async () => {
    await mountLogin('https://hub.example.com')
    expect(screen.getByPlaceholderText('https://hub.local:4443')).toBeTruthy()
    expect(screen.getByText('Sign in on your hub')).toBeTruthy()
    expect(screen.queryByPlaceholderText('Username')).toBeNull()
    expect(screen.queryByPlaceholderText('Password')).toBeNull()
  })

  it('keeps the password form when the page is the hub origin', async () => {
    await mountLogin(window.location.origin)
    expect(screen.getByPlaceholderText('Username')).toBeTruthy()
    expect(screen.queryByText('Sign in on your hub')).toBeNull()
  })

  it('keeps the password form on native', async () => {
    setTestPlatform('ios')
    await mountLogin('https://hub.example.com')
    expect(screen.getByPlaceholderText('Username')).toBeTruthy()
  })

  it('a second click while the popup is pending keeps one listener and one pending entry', async () => {
    const location = { href: 'about:blank' }
    const popup = { location, close: vi.fn() } as unknown as Window
    vi.spyOn(window, 'open').mockReturnValue(popup)
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    await mountLogin('https://hub.example.com')
    const button = screen.getByText('Sign in on your hub')
    await act(async () => {
      fireEvent.click(button)
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    await act(async () => {
      fireEvent.click(button)
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    const pending = Object.keys(window.localStorage).filter((k) => k.startsWith('dominevo:web-handoff:'))
    expect(pending).toHaveLength(1)
    const count = (spy: typeof add): number => spy.mock.calls.filter(([type]) => type === 'message').length
    expect(count(add) - count(remove)).toBe(1)
    vi.restoreAllMocks()
    window.localStorage.clear()
  })
})
