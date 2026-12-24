/**
 * @vitest-environment jsdom
 *
 * Signing out never leaves a link behind (planning#1252), through the real `ServerProvider` and the (app) layout's
 * gate (`useStashAtGate`): connected -> sign out -> the layout re-renders without a session at the page the person
 * signed out from -> the next login lands on the cameras, not on that page. A link opened while signed out (a fresh
 * layout) is still kept for the login.
 */
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { useServer } from '../ServerProvider.js'
import { signInWrite, ServerStore } from '../../connection/server-store.js'
import { asyncKvStore } from '../kv-async-storage.js'
import { secureKvStore } from '../kv-secure-storage.js'
import { PendingLinkLanding, PendingLinkSpent, useStashAtGate } from '../../navigation/PendingLinkLanding.js'
import { _resetPendingDeepLink, stashPendingDeepLink } from '../../navigation/pending-deep-link.js'

const redirects: string[] = []
vi.mock('expo-router', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  Redirect: ({ href }: { href: string }) => {
    redirects.push(href)
    return null
  },
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }
const PAGE = '/settings?tab=general'
const LIVE = `h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 7200 })).toString('base64')}.s`
const store = new ServerStore(asyncKvStore, { secrets: secureKvStore })

let signOut: () => Promise<unknown> = async () => undefined
let isConnected = false

/** The (app) layout's gate, with the real hook: connected mounts the spend, unauthenticated stashes. */
function Layout(): React.JSX.Element | null {
  const { server, token, loading, signOut: out } = useServer()
  signOut = out
  const connected = server !== null && token !== null
  isConnected = !loading && connected
  useStashAtGate(!loading && connected, PAGE)
  return !loading && connected ? React.createElement(PendingLinkSpent) : null
}

beforeEach(async () => {
  _resetPendingDeepLink()
  isConnected = false
  redirects.length = 0
  await store.removeServer(HUB.id)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/api/release-identity')) return new Response(JSON.stringify({ productVersion: null, serverVersion: null }), { status: 200 })
      if (url.endsWith('/auth.getServerName')) return new Response('{}', { status: 404 })
      return new Response(JSON.stringify({ result: { data: { json: { success: true, revoked: 1 } } } }), { status: 200 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function mountConnected(): Promise<void> {
  await store.upsertServer(HUB)
  await store.setSession(HUB.id, signInWrite({ token: LIVE, refreshToken: 'csr_1' }))
  await store.setActive(HUB.id)
  mountScreen(React.createElement(Layout), { abovePersonScope: true })
  await vi.waitFor(() => expect(isConnected).toBe(true))
  // The link this session started with is on screen and spent; only what the sign-out does next is under test.
  _resetPendingDeepLink()
}

describe('a link never outlives the session it was opened in', () => {
  it('sign out on a page, log in again: the cameras, not that page', async () => {
    await mountConnected()
    await act(async () => {
      await signOut()
    })
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/cameras'])
  })
})

describe('a link still stashed when the session ends', () => {
  it('is discarded by the sign-out', async () => {
    await mountConnected()
    stashPendingDeepLink('/camera/7')
    await act(async () => {
      await signOut()
    })
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual(['/cameras'])
  })
})

describe('a link opened while signed out is kept for the login', () => {
  it('a fresh layout, never connected, stashes its page', async () => {
    mountScreen(React.createElement(Layout))
    await vi.waitFor(() => expect(true).toBe(true))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    render(React.createElement(PendingLinkLanding))
    expect(redirects).toEqual([PAGE])
  })
})
