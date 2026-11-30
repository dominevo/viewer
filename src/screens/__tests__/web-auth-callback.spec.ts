/**
 * @vitest-environment jsdom
 *
 * `/auth/callback` on a foreign origin: the query leaves the address bar before
 * anything reads it, the popup only forwards, a tab finishes the sign-in with
 * the single-use pending entry found by state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen } from '@testing-library/react'
import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { PENDING_PREFIX, savePending } from '../../auth/web-handoff.js'
import { SIGNIN_CHANNEL, SIGNIN_MESSAGE, SIGNIN_POPUP_NAME } from '../../auth/web-handoff-window.js'
import { WebAuthCallbackScreen } from '../WebAuthCallbackScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = 'https://hub.example'
const okBody = JSON.stringify({
  result: { data: { json: { token: 'tok', refreshToken: 'ref', user: { id: '1', username: 'u', isAdmin: false } } } },
})
const pendingKeys = (): string[] => Object.keys(window.localStorage).filter((k) => k.startsWith(PENDING_PREFIX))

async function mountCallback(search: string): Promise<void> {
  window.history.replaceState(null, '', `/auth/callback${search}`)
  mountScreen(React.createElement(WebAuthCallbackScreen), { pathname: '/auth/callback' })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

beforeEach(async () => {
  await AsyncStorage.clear()
  window.localStorage.clear()
  window.name = ''
  setTestPlatform('web')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.name = ''
  window.history.replaceState(null, '', '/')
  setTestPlatform('ios')
})

describe('WebAuthCallbackScreen in a tab', () => {
  it('strips the query, redeems the pending entry once, and goes home', async () => {
    savePending(window.localStorage, { state: 'st1', codeVerifier: 'v'.repeat(43), hubUrl: HUB })
    const fetchSpy = vi.fn(async () => new Response(okBody))
    vi.stubGlobal('fetch', fetchSpy)
    await mountCallback('?code=c1&state=st1')
    expect(window.location.search).toBe('')
    const redeems = (fetchSpy.mock.calls as unknown[][]).filter((c) => String(c[0]).includes('redeemHandoffCode'))
    expect(redeems).toHaveLength(1)
    expect(pendingKeys()).toHaveLength(0)
    expect(routerCalls().some((c) => c.kind === 'replace')).toBe(true)
  })

  it('shows the error and strips the query when nothing is pending (no second use)', async () => {
    const fetchSpy = vi.fn(async () => new Response(okBody))
    vi.stubGlobal('fetch', fetchSpy)
    await mountCallback('?code=c1&state=gone')
    expect(window.location.search).toBe('')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(screen.getByText('Back to sign in')).toBeTruthy()
  })

  it('strips the query when the hub refused', async () => {
    savePending(window.localStorage, { state: 'st2', codeVerifier: 'v'.repeat(43), hubUrl: HUB })
    await mountCallback('?error=cancelled&state=st2')
    expect(window.location.search).toBe('')
    expect(pendingKeys()).toHaveLength(0)
    expect(screen.getByText('Back to sign in')).toBeTruthy()
  })
})

describe('WebAuthCallbackScreen in the sign-in popup', () => {
  it('only forwards the answer (query already stripped), never redeems, and closes', async () => {
    window.name = SIGNIN_POPUP_NAME
    savePending(window.localStorage, { state: 'st3', codeVerifier: 'v'.repeat(43), hubUrl: HUB })
    const fetchSpy = vi.fn(async () => new Response(okBody))
    vi.stubGlobal('fetch', fetchSpy)
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const postMessage = vi.fn()
    Object.defineProperty(window, 'opener', { value: { postMessage }, configurable: true })
    const heard: unknown[] = []
    const channel = new BroadcastChannel(SIGNIN_CHANNEL)
    channel.onmessage = (e) => heard.push(e.data)
    await mountCallback('?code=c3&state=st3')
    await new Promise((resolve) => setTimeout(resolve, 20))
    channel.close()
    Object.defineProperty(window, 'opener', { value: null, configurable: true })
    expect(window.location.search).toBe('')
    expect(postMessage).toHaveBeenCalledWith({ type: SIGNIN_MESSAGE, search: '?code=c3&state=st3' }, window.location.origin)
    expect(heard).toEqual([{ type: SIGNIN_MESSAGE, search: '?code=c3&state=st3' }])
    expect(close).toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(pendingKeys()).toHaveLength(1)
  })
})
