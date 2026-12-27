/**
 * @vitest-environment jsdom
 *
 * What could bring a signed-out admin session back: a page that writes its
 * renewed pair, and a cookie the hub did not clear (planning#1689).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_ACCESS_TOKEN_KEY, ADMIN_REFRESH_TOKEN_KEY } from '../../device-embed/device-embed-url.js'
import { COOKIE_LEFT_STORAGE_KEY, hubCookieUsable, signOutBrowser } from '../browser-sign-out.js'

const jwt = (claims: Record<string, unknown>): string => `h.${Buffer.from(JSON.stringify(claims)).toString('base64')}.s`
const ORIGIN = window.location.origin
const storage = window.localStorage

let reachable = true
let calls: string[] = []

beforeEach(() => {
  storage.clear()
  reachable = true
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown, init?: RequestInit) => {
      if (!reachable) return Promise.reject(new Error('unreachable'))
      calls.push(`${String(input).split('/').at(-1) ?? ''} ${new Headers(init?.headers).get('authorization') ?? ''}`.trim())
      return Promise.resolve(new Response(JSON.stringify({ result: { data: { json: { success: true, revoked: 1 } } } }), { status: 200 }))
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

/** Another document of this origin writes its pair: the browser tells this one. */
function writtenElsewhere(token: string): void {
  storage.setItem(ADMIN_ACCESS_TOKEN_KEY, token)
  storage.setItem(ADMIN_REFRESH_TOKEN_KEY, 'renewed')
  window.dispatchEvent(new StorageEvent('storage', { key: ADMIN_ACCESS_TOKEN_KEY, newValue: token }))
}

describe('a pair written after the sign-out', () => {
  it('is removed and ended again when it is of the session that was signed out', async () => {
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'one' }))
    reachable = false
    await signOutBrowser(null, 50)
    reachable = true
    const renewed = jwt({ sid: 'one', exp: 2 })
    writtenElsewhere(renewed)
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBeNull()
    expect(storage.getItem(ADMIN_REFRESH_TOKEN_KEY)).toBeNull()
    await vi.waitFor(() => expect(calls).toEqual(expect.arrayContaining([`auth.logout Bearer ${renewed}`, 'session'])))
  })

  it('is removed whole when its keys arrive one by one', async () => {
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'one' }))
    await signOutBrowser(null, 50)
    writtenElsewhere(jwt({ sid: 'one', exp: 3 }))
    storage.setItem(ADMIN_REFRESH_TOKEN_KEY, 'late')
    window.dispatchEvent(new StorageEvent('storage', { key: ADMIN_REFRESH_TOKEN_KEY, newValue: 'late' }))
    expect(storage.getItem(ADMIN_REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('stays when somebody signed in again', async () => {
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'two' }))
    await signOutBrowser(null, 50)
    const next = jwt({ sid: 'three' })
    writtenElsewhere(next)
    window.dispatchEvent(new StorageEvent('storage', { key: ADMIN_REFRESH_TOKEN_KEY, newValue: 'renewed' }))
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBe(next)
    expect(storage.getItem(ADMIN_REFRESH_TOKEN_KEY)).toBe('renewed')
  })
})

describe('the cookie of a signed-out session', () => {
  it('signs nobody in until the hub cleared it', async () => {
    reachable = false
    await signOutBrowser(null, 50)
    expect(await hubCookieUsable(ORIGIN)).toBe(false)
    reachable = true
    expect(await hubCookieUsable(ORIGIN)).toBe(true)
    expect(calls).toEqual(['session'])
    expect(storage.getItem(COOKIE_LEFT_STORAGE_KEY)).toBeNull()
  })

  it('is replaced by a later sign-in, which is not undone', async () => {
    reachable = false
    await signOutBrowser(null, 50)
    reachable = true
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'later' }))
    expect(await hubCookieUsable(ORIGIN)).toBe(true)
    expect(calls).toEqual([])
  })

  it('is noted with the ids of the sessions, never with a token', async () => {
    reachable = false
    const [admin, leaving] = [jwt({ sid: 'noted-admin' }), jwt({ sid: 'noted-viewer' })]
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, admin)
    await signOutBrowser(leaving, 50)
    const noted = storage.getItem(COOKIE_LEFT_STORAGE_KEY) ?? ''
    expect(JSON.parse(noted)).toEqual(expect.arrayContaining(['noted-admin', 'noted-viewer']))
    expect(noted).not.toContain(admin)
    expect(noted).not.toContain(leaving)
  })

  it('is not taken for a later one when an admin page wrote the old session back meanwhile', async () => {
    reachable = false
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'gone' }))
    await signOutBrowser(null, 50)
    // The viewer page is closed: nothing hears the admin page write, and the next page starts anew.
    vi.resetModules()
    const next = await import('../browser-sign-out.js')
    const renewed = jwt({ sid: 'gone', exp: 9 })
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, renewed)
    storage.setItem(ADMIN_REFRESH_TOKEN_KEY, 'renewed')
    expect(await next.hubCookieUsable(ORIGIN)).toBe(false)
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBeNull()
    expect(storage.getItem(ADMIN_REFRESH_TOKEN_KEY)).toBeNull()

    reachable = true
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, renewed)
    expect(await next.hubCookieUsable(ORIGIN)).toBe(true)
    expect([...calls].sort()).toEqual([`auth.logout Bearer ${renewed}`, 'session'])
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).toBeNull()
    expect(storage.getItem(COOKIE_LEFT_STORAGE_KEY)).toBeNull()
  })

  it.each(['1', 'not json', '{"sid":"x"}', '[4]'])('counts as left when the note reads %s, with no session known', async (value) => {
    storage.setItem(COOKIE_LEFT_STORAGE_KEY, value)
    reachable = false
    expect(await hubCookieUsable(ORIGIN)).toBe(false)
    storage.setItem(COOKIE_LEFT_STORAGE_KEY, value)
    storage.setItem(ADMIN_ACCESS_TOKEN_KEY, jwt({ sid: 'x' }))
    expect(await hubCookieUsable(ORIGIN)).toBe(true)
    expect(storage.getItem(ADMIN_ACCESS_TOKEN_KEY)).not.toBeNull()
  })

  it('is used as before when nothing was signed out', async () => {
    expect(await hubCookieUsable(ORIGIN)).toBe(true)
    expect(calls).toEqual([])
  })
})

it('blocked storage does not stop the sign-out', async () => {
  const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new Error('blocked')
  })
  await expect(signOutBrowser(null, 50)).resolves.toBeUndefined()
  expect(calls).toEqual(['session'])
  blocked.mockRestore()
})

it('blocked storage: the cookie left behind is remembered while the page lives', async () => {
  const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new Error('blocked')
  })
  reachable = false
  await signOutBrowser(null, 50)
  expect(await hubCookieUsable(ORIGIN)).toBe(false)
  reachable = true
  expect(await hubCookieUsable(ORIGIN)).toBe(true)
  expect(calls).toEqual(['session'])
  // Cleared: nothing is left to try again.
  expect(await hubCookieUsable(ORIGIN)).toBe(true)
  expect(calls).toEqual(['session'])
  blocked.mockRestore()
})
