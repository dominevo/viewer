/**
 * @vitest-environment jsdom
 *
 * A password sign-in lifts the pause on this device's certificate only for its
 * owner (planning#1562). Mounted on the real `LoginScreen`; only the wire is faked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { deviceCertDeps } from '../../device-cert/deps.js'
import { useDeviceNotice } from '../../device-cert/device-notice-store.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { LoginScreen } from '../LoginScreen.js'

interface WireLogin {
  readonly status: 'success'
  readonly token: string
  readonly factors: readonly string[]
  readonly refreshToken: string | null
}
const wire = vi.hoisted(() => ({ login: vi.fn<() => Promise<WireLogin>>() }))

vi.mock('../../auth/login.js', () => ({ login: wire.login, verifyTotp: vi.fn(), verifyPasskey: vi.fn() }))
vi.mock('../../auth/web-handoff.js', async (original) => ({
  ...(await original<typeof import('../../auth/web-handoff.js')>()),
  isForeignOrigin: () => false,
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = 'https://hub.example.com:4443'

function tokenOf(userId: string): string {
  const claims = { userId, username: userId, exp: Math.floor(Date.now() / 1000) + 7200 }
  return `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
}

async function certificateOfA(autoLogin: boolean): Promise<void> {
  await deviceCertDeps.store.put(HUB, {
    credentialId: 'cred-1',
    certPem: 'PEM-1',
    notAfter: Date.now() + 1_000_000_000,
    issuedAt: 0,
    username: 'user-a',
    userId: 'user-a',
    definitiveRefusals: 0,
    autoLogin,
  })
}

async function signInAs(userId: string): Promise<void> {
  wire.login.mockResolvedValue({ status: 'success', token: tokenOf(userId), factors: [], refreshToken: null })
  const Login = (): React.ReactElement => LoginScreen({ initialServerUrl: HUB })
  mountScreen(React.createElement(Login), { pathname: '/' })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  fireEvent.change(screen.getByPlaceholderText('Username'), { target: { value: userId } })
  fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'secret' } })
  await act(async () => {
    fireEvent.keyDown(screen.getByPlaceholderText('Password'), { key: 'Enter', code: 'Enter' })
  })
  // The offer is raised right after the certificate was looked at.
  await vi.waitFor(() => expect(useDeviceNotice.getState().enrollOfferPending).toBe(true))
}

const armed = async (): Promise<boolean | undefined> => (await deviceCertDeps.store.get(HUB))?.autoLogin

beforeEach(async () => {
  await AsyncStorage.clear()
  setTestPlatform('web')
  useDeviceNotice.getState().setEnrollOfferPending(false)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setTestPlatform('ios')
})

describe('a password sign-in on a device that holds the certificate of A', () => {
  it('as somebody else: the certificate may not sign in by itself', async () => {
    // Armed, so that "stopped" is something this sign-in did.
    await certificateOfA(true)
    await signInAs('user-b')
    await vi.waitFor(async () => expect(await armed()).toBe(false))
  })

  it('as A: it may again', async () => {
    await certificateOfA(false)
    await signInAs('user-a')
    await vi.waitFor(async () => expect(await armed()).toBe(true))
  })
})
