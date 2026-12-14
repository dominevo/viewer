/**
 * @vitest-environment jsdom
 *
 * The LAN hubs on the add-server screen: found hubs are suggested above the
 * address field, a tap fills it, and every state of the search is spoken.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { mountScreen } from '../../testing/mount.js'
import { LoginScreen, type LoginScreenProps } from '../LoginScreen.js'
import type { HubBrowser, MdnsService } from '../../connection/hub-discovery-model.js'

const loginCalls = vi.hoisted(() => [] as string[][])
vi.mock('../../auth/login.js', () => ({
  login: (url: string, user: string, pass: string) => {
    loginCalls.push([url, user, pass])
    return new Promise(() => undefined)
  },
  verifyTotp: () => new Promise(() => undefined),
}))

vi.mock('../../auth/web-handoff.js', async (original) => ({
  ...(await original<typeof import('../../auth/web-handoff.js')>()),
  // These specs sign in with a password as the hub's own page; the foreign-origin screen is web-handoff-login.spec.ts.
  isForeignOrigin: () => false,
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB: MdnsService = {
  name: 'Home hub',
  host: 'hub.local.',
  port: 443,
  addresses: ['192.0.2.9'],
  txt: { role: 'hub', hubId: 'hub-0123456789abcdef', url: 'https://hub.lan:8443', version: '0.9.1' },
}

function fake() {
  let handlers: Parameters<HubBrowser['start']>[0] | null = null
  const createBrowser = (): HubBrowser => ({ start: (h) => void (handlers = h), stop: () => undefined })
  return { createBrowser, emit: (s: MdnsService) => handlers?.onService(s), fail: () => handlers?.onError(new Error('x')) }
}

/**
 * The search is bounded by a timer in the hook. A real, short bound raced the
 * mount itself: on a loaded host the first render outlasted it, the search
 * ended, and a hub emitted afterwards was dropped. So no spec here lets real
 * time end a search: the bound is out of reach unless a spec owns the clock.
 */
const SEARCH_NEVER_TIMES_OUT_MS = 24 * 60 * 60_000
const SEARCH_TIMEOUT_MS = 50

async function mount(f: ReturnType<typeof fake>, props: LoginScreenProps = {}): Promise<void> {
  const merged: LoginScreenProps = { discovery: { createBrowser: f.createBrowser, timeoutMs: SEARCH_NEVER_TIMES_OUT_MS }, ...props }
  // Called as a function inside a component: its hooks run in that render.
  const Harness = () => LoginScreen(merged)
  mountScreen(React.createElement(Harness))
  await act(async () => {
    // Under a faked clock the macrotask turn is taken by advancing it by nothing.
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
    else await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('login — hubs found on the LAN', () => {
  it('shows a pending state first, never "none found"', async () => {
    await mount(fake())
    expect(screen.getByText('Searching your network…')).toBeTruthy()
    expect(screen.queryByText('No hub found on this network')).toBeNull()
  })

  it('lists a found hub with its address and version; a tap fills the address field', async () => {
    const f = fake()
    await mount(f)
    act(() => f.emit(HUB))
    expect(screen.getByText('Home hub')).toBeTruthy()
    expect(screen.getByText('v0.9.1')).toBeTruthy()
    expect(screen.getByTestId('hub-address-lanHttps')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    expect(await screen.findByDisplayValue('https://hub.lan:8443')).toBeTruthy()
  })

  it('a tap continues like a typed address: the username is focused', async () => {
    const f = fake()
    await mount(f)
    act(() => f.emit(HUB))
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.activeElement).toBe(screen.getAllByPlaceholderText('Username')[0])
    expect(loginCalls).toEqual([])
  })

  it('a tap signs in straight away when the credentials were already typed', async () => {
    loginCalls.length = 0
    const f = fake()
    await mount(f)
    fireEvent.change(screen.getAllByPlaceholderText('Username')[0]!, { target: { value: 'alice' } })
    fireEvent.change(screen.getAllByPlaceholderText('Password')[0]!, { target: { value: 'pw' } })
    act(() => f.emit(HUB))
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    await vi.waitFor(() => expect(loginCalls).toEqual([['https://hub.lan:8443', 'alice', 'pw']]))
  })

  it('says so when nothing is found, and offers Search again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const f = fake()
    await mount(f, { discovery: { createBrowser: f.createBrowser, timeoutMs: SEARCH_TIMEOUT_MS } })
    // One tick short of the bound the search is still open: nothing is claimed absent.
    act(() => void vi.advanceTimersByTime(SEARCH_TIMEOUT_MS - 1))
    expect(screen.getByText('Searching your network…')).toBeTruthy()
    expect(screen.queryByText('No hub found on this network')).toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByText('No hub found on this network')).toBeTruthy()
    expect(screen.getByText('Search again')).toBeTruthy()
  })

  it('says so when the search could not run', async () => {
    const f = fake()
    await mount(f)
    act(() => f.fail())
    expect(screen.getByText(/search could not run/)).toBeTruthy()
  })

  it('is absent when the address is already named (a link, a re-sign-in)', async () => {
    await mount(fake(), { initialServerUrl: 'https://known.example.com' })
    expect(screen.queryByText('Hubs on this network')).toBeNull()
  })
})
