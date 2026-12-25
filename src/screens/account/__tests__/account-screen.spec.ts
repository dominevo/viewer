/**
 * @vitest-environment jsdom
 *
 * The active server's page (Settings, planning#1118) mounted: the sections that left
 * the viewer's Settings are here — Servers, This device, Tokens, the sign-in
 * methods and the sessions — and the tokens work as they did: listed (own only,
 * expiry highlighted), opened, extended and revoked, a new one minted and shown
 * once.
 */
import { CommandOutcomeUnknownError } from '@dominevo/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import { hubCalls } from '../../../testing/hub-stub.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { mountServerTab } from '../../../testing/mount-server-tab.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const ME = { id: 'u1', username: 'operator', isAdmin: true }
const DAY = 86_400_000
const NOW = Date.now()

/** An admin's list carries other users' tokens too; only u1's are this account's. */
const TOKENS = [
  {
    id: 'mine',
    subjectId: 'u1',
    label: 'Kitchen wall',
    scopes: [{ type: 'share-view', grant: { kind: 'grid-view', deviceIds: [1, 2, 3] } }],
    createdAt: NOW - 3 * DAY,
    expiresAt: NOW + 2 * DAY,
    lastUsedAt: NOW - DAY,
    revokedAt: null,
  },
  {
    id: 'theirs',
    subjectId: 'u2',
    label: 'Somebody else',
    scopes: ['*'],
    createdAt: NOW - DAY,
    expiresAt: NOW + 30 * DAY,
    lastUsedAt: null,
    revokedAt: null,
  },
]

const HUB = {
  'auth.me': ME,
  'auth.listTokens': TOKENS,
  'auth.revokeToken': { success: true },
  'auth.extendToken': TOKENS[0],
  'auth.mintToken': { token: 'SECRET-ONCE', record: { ...TOKENS[0], id: 'new', label: 'Hall' } },
  'auth.listOwnSessions': [],
  'auth.listOwnPasskeys': [{ credentialId: 'c1', label: 'MacBook', createdAt: 1, lastUsedAt: null, transports: [] }],
  'auth.getOwnPasskeySecondFactorPreference': { enabled: false },
  'auth.getOwnTotpStatus': { enabled: false, confirmedAt: null },
  'auth.listOwnExternalIdentities': [],
  'auth.listLinkableProviders': [],
}

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('the active server page', () => {
  it('renders the moved sections: tokens, passkeys, and no Servers section', async () => {
    mountServerTab('Security', { hub: HUB })
    expect(await screen.findByText('Kitchen wall')).toBeTruthy()
    expect(screen.queryByText('Servers')).toBeNull()
    expect(screen.queryByText('Add server')).toBeNull()
    expect(await screen.findByText('Kitchen wall')).toBeTruthy()
    expect(await screen.findByText('MacBook')).toBeTruthy()
  })
})

describe('Account → Active sessions', () => {
  const SESSIONS = [
    { id: 'ls_me', userId: 'u1', method: 'handoff', refreshable: true, createdAt: 1, lastUsedAt: 30, expiresAt: 99, client: 'Dominevo/1 CFNetwork/1568 Darwin/24.1.0', ip: '10.0.0.5', current: true },
    { id: 'ls_mac', userId: 'u1', method: 'password', refreshable: true, createdAt: 1, lastUsedAt: 20, expiresAt: 99, client: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', ip: '10.0.0.9', current: false },
  ]

  it('is folded under its title with the count (operator-approved layout, 2026-10-21)', async () => {
    mountServerTab('Security', { hub: { ...HUB, 'auth.listOwnSessions': SESSIONS } })
    expect(await screen.findByText('Active sessions')).toBeTruthy()
    expect(await screen.findByText('2')).toBeTruthy()
    expect(screen.queryByText('Safari on macOS')).toBeNull()
    act(() => {
      fireEvent.click(screen.getByText('Active sessions'))
    })
    expect(await screen.findByText('Safari on macOS')).toBeTruthy()
  })
})

describe('the active server page for a non-admin', () => {
  const VIEWER_HUB = { ...HUB, 'auth.me': { id: 'u1', username: 'operator', isAdmin: false } }

  it('shows every section, owning only its own tokens', async () => {
    mountServerTab('Security', { hub: VIEWER_HUB })
    expect(await screen.findByText('Kitchen wall')).toBeTruthy()
    expect(screen.queryByText('Somebody else')).toBeNull()
    expect(await screen.findByText('MacBook')).toBeTruthy()
  })

  it('offers no Admin token, so minting never asks for a re-authentication', async () => {
    mountServerTab('Security', { hub: VIEWER_HUB })
    await screen.findByText('Kitchen wall')
    act(() => {
      fireEvent.click(screen.getByText('New token'))
    })
    await screen.findByLabelText('Name')
    expect(screen.queryByText('Admin')).toBeNull()
    expect(screen.queryByText('Confirm it’s you')).toBeNull()
    expect(hubCalls().some((c) => c.path === 'auth.reauthenticate')).toBe(false)
  })
})

describe('Account → Tokens', () => {
  it("lists this account's tokens only, with what each may do and its dates", async () => {
    mountServerTab('Security', { hub: HUB })
    expect(await screen.findByText('Kitchen wall')).toBeTruthy()
    expect(screen.queryByText('Somebody else')).toBeNull()
    expect(screen.getByText('Live view · 3 cameras')).toBeTruthy()
    expect(screen.getByText(/^Created .* · Expires .* · Last used /)).toBeTruthy()
  })

  it('a tap opens the token; Revoke asks first, then revokes that token', async () => {
    mountServerTab('Security', { hub: HUB })
    await screen.findByText('Kitchen wall')
    act(() => {
      fireEvent.click(screen.getByTestId('token-row-mine'))
    })
    act(() => {
      fireEvent.click(screen.getByTestId('token-revoke'))
    })
    expect(hubCalls().some((c) => c.path === 'auth.revokeToken')).toBe(false)
    const confirmButtons = await screen.findAllByText('Revoke')
    act(() => {
      fireEvent.click(confirmButtons[confirmButtons.length - 1] as HTMLElement)
    })
    await waitFor(() => {
      expect(hubCalls().find((c) => c.path === 'auth.revokeToken')?.input).toEqual({ id: 'mine' })
    })
  })

  it('a revoke whose outcome is not known is not titled a failure', async () => {
    mountServerTab('Security', {
      hub: {
        ...HUB,
        'auth.revokeToken': () => {
          throw new CommandOutcomeUnknownError()
        },
      },
    })
    await screen.findByText('Kitchen wall')
    act(() => {
      fireEvent.click(screen.getByTestId('token-row-mine'))
    })
    act(() => {
      fireEvent.click(screen.getByTestId('token-revoke'))
    })
    const confirmButtons = await screen.findAllByText('Revoke')
    act(() => {
      fireEvent.click(confirmButtons[confirmButtons.length - 1] as HTMLElement)
    })
    expect(await screen.findByText('Connection lost: it is not known whether the command was carried out. Check before trying again.')).toBeTruthy()
    expect(screen.getByText('Outcome unknown')).toBeTruthy()
  })

  it('Extend moves the expiry of that token in place', async () => {
    mountServerTab('Security', { hub: HUB })
    await screen.findByText('Kitchen wall')
    act(() => {
      fireEvent.click(screen.getByTestId('token-row-mine'))
    })
    act(() => {
      fireEvent.click(screen.getByTestId('token-extend'))
    })
    await waitFor(() => {
      expect(hubCalls().find((c) => c.path === 'auth.extendToken')?.input).toEqual({ id: 'mine', expiresIn: 30 * 86_400 })
    })
  })

  it('a new view token is minted for every camera and its secret shown once', async () => {
    const cameras = [
      { id: 1, name: 'Dispensa', type: 'Camera', isCamera: true, online: true, features: [] },
      { id: 2, name: 'Garage', type: 'Camera', isCamera: true, online: true, features: [] },
    ]
    mountServerTab('Security', { hub: { ...HUB, 'deviceManager.listAll': cameras } })
    await screen.findByText('Kitchen wall')
    act(() => {
      fireEvent.click(screen.getByText('New token'))
    })
    const label = await screen.findByLabelText('Name')
    act(() => {
      fireEvent.change(label, { target: { value: 'Hall' } })
    })
    act(() => {
      fireEvent.click(screen.getByTestId('token-create'))
    })
    await waitFor(() => {
      expect(hubCalls().find((c) => c.path === 'auth.mintToken')?.input).toEqual({
        label: 'Hall',
        scopes: [{ type: 'share-view', grant: { kind: 'grid-view', deviceIds: [1, 2] } }],
        expiresIn: 30 * 86_400,
      })
    })
    expect((await screen.findByTestId('token-secret')).textContent).toBe('SECRET-ONCE')
  })
})
