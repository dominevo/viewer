/**
 * @vitest-environment jsdom
 *
 * `useAuthHeaders` as a plugin calls it: the sign-in goes to the connected hub
 * and to an address the role election settled on for that hub, and to nothing
 * else. The answer is decided when the function is CALLED, so a plugin that
 * kept the function from an earlier render gets the header once the election
 * has answered.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

const HUB_A = 'https://hub-a.example:4443'
const HUB_B = 'https://hub-b.example:4443'
const ELECTED = 'https://media.example:8443'
const BEARER = { Authorization: 'Bearer tok' }

const h = vi.hoisted(() => ({ serverUrl: 'https://hub-a.example:4443' as string | null, token: 'tok' as string | null }))

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: h.token }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: h.serverUrl, bearer: null }) }))

import { resolveRoleOrigin } from '../../connection/role-origin.js'
import { dropPreviousHubCache } from '../../connection/server-switch.js'
import { clearElectedOrigins, recordElectedOrigin } from '../../connection/trusted-origins.js'
import { useAuthHeaders } from '../kit-hub-url.js'

beforeEach(() => {
  h.serverUrl = HUB_A
  h.token = 'tok'
})
afterEach(() => {
  cleanup()
  clearElectedOrigins()
})

const headersFor = (): ((url: string) => Record<string, string> | undefined) => renderHook(() => useAuthHeaders()).result.current

describe('useAuthHeaders', () => {
  it('the connected hub gets the sign-in', () => {
    expect(headersFor()(`${HUB_A}/addon/x/a.jpg`)).toEqual(BEARER)
  })

  it('a foreign origin gets none, even one a hub answer named', () => {
    const headers = headersFor()
    expect(headers('https://elsewhere.example/a.jpg')).toBeUndefined()
    expect(headers('https://hub-a.example:9999/a.jpg')).toBeUndefined()
    expect(headers(`${ELECTED}/a.jpg`)).toBeUndefined()
  })

  it('an address elected for the connected hub gets the sign-in', () => {
    recordElectedOrigin(HUB_A, ELECTED)
    expect(headersFor()(`${ELECTED}/a.jpg`)).toEqual(BEARER)
  })

  it('elected for hub A while connected to hub B: none', () => {
    recordElectedOrigin(HUB_A, ELECTED)
    h.serverUrl = HUB_B
    const headers = headersFor()
    expect(headers(`${ELECTED}/a.jpg`)).toBeUndefined()
    expect(headers(`${HUB_A}/a.jpg`)).toBeUndefined()
    expect(headers(`${HUB_B}/a.jpg`)).toEqual(BEARER)
  })

  it('after a hub switch the old election counts for nothing', async () => {
    recordElectedOrigin(HUB_A, ELECTED)
    const headers = headersFor()
    expect(headers(`${ELECTED}/a.jpg`)).toEqual(BEARER)
    await dropPreviousHubCache({ cancelQueries: async () => undefined, clear: () => undefined })
    expect(headers(`${ELECTED}/a.jpg`)).toBeUndefined()
  })

  it('a function kept from BEFORE the election gives the header once the election has answered', async () => {
    const kept = headersFor()
    expect(kept(`${ELECTED}/a.jpg`)).toBeUndefined()
    const origin = await resolveRoleOrigin('some:role', HUB_A, {
      fetchRole: async () => ({ follow: 'connection', baseUrls: [ELECTED] }),
      race: async () => ({ winner: ELECTED, results: [] }),
      pageProtocol: null,
    })
    expect(kept(`${origin.url}/a.jpg`)).toEqual(BEARER)
  })

  it('a local file, a signed link and a signed-out session stay without it', () => {
    expect(headersFor()('file:///cache/a.jpg')).toBeUndefined()
    expect(headersFor()(`${HUB_A}/addon/snapshot/link/7.jpg?exp=1&sig=abc`)).toBeUndefined()
    h.token = null
    expect(headersFor()(`${HUB_A}/a.jpg`)).toBeUndefined()
  })
})
