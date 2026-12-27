/**
 * @vitest-environment jsdom
 *
 * The boot gate asks whether the hub's cookie may be used before it signs in
 * with it (planning#1689). Through the real `HubSessionBootstrap`.
 */
import { cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { COOKIE_LEFT_STORAGE_KEY } from '../browser-sign-out.js'
import { HubSessionBootstrap } from '../HubSessionBootstrap.js'

const ORIGIN = 'https://hub.test'
const PATH = '/viewer/dominevo/cameras'
const realLocation = window.location
const assign = vi.fn()

let calls: string[] = []
let cookieCleared = true

beforeEach(() => {
  setTestPlatform('web')
  setAdminFrameForTest(false)
  window.localStorage.clear()
  window.sessionStorage.clear()
  window.localStorage.setItem(COOKIE_LEFT_STORAGE_KEY, '["signed-out"]')
  assign.mockReset()
  calls = []
  Object.defineProperty(window, 'location', { configurable: true, value: { origin: ORIGIN, pathname: PATH, search: '', assign } })
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown, init?: RequestInit) => {
      const what = `${init?.method ?? 'GET'} ${String(input).split('/').at(-1) ?? ''}`
      calls.push(what)
      if (what === 'DELETE session') return Promise.resolve(new Response('{}', { status: cookieCleared ? 200 : 503 }))
      return Promise.resolve(
        new Response(JSON.stringify({ error: { json: { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED', httpStatus: 401 } } } }), {
          status: 401,
        }),
      )
    }),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
  window.localStorage.clear()
  window.sessionStorage.clear()
  setTestPlatform('ios')
})

const mount = (): ReturnType<typeof mountScreen> =>
  mountScreen(React.createElement(HubSessionBootstrap, { fallback: React.createElement('div', { 'data-testid': 'manual-login' }) }))
const exchanges = (): readonly string[] => calls.filter((what) => what.includes('auth.exchangeSession'))

describe('the cookie of a signed-out session, at the boot of the page', () => {
  it('is never exchanged while the hub does not clear it: the manual login shows', async () => {
    cookieCleared = false
    const view = mount()
    await vi.waitFor(() => expect(view.queryByTestId('manual-login')).not.toBeNull())
    expect(calls).toContain('DELETE session')
    expect(exchanges()).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  it('is cleared first, and the page then goes to the hub login', async () => {
    cookieCleared = true
    mount()
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(`${ORIGIN}/login?redirect=${encodeURIComponent(PATH)}`))
    expect(calls.indexOf('DELETE session')).toBeLessThan(calls.indexOf('POST auth.exchangeSession'))
    expect(calls).toContain('DELETE session')
  })
})
