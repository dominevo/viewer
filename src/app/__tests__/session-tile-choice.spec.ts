/**
 * @vitest-environment jsdom
 *
 * A session change drops what an administrator read about a device's tile choice (planning#1420 review). The answer
 * is operator-only and its key is not scoped to the session: an account that signs in on the same hub while the cache
 * is warm must not be shown it, whether it is a viewer (never asked) or another administrator (pending until the hub
 * answers HIM).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React, { useEffect } from 'react'

import { useIsAdmin } from '../../data/use-me.js'
import { FAN_ID, fanOptions } from '../../device-tile-choice/fixtures/tile-choice-fixtures.js'
import type { TileChoiceState } from '../../device-tile-choice/tile-choice-model.js'
import { useTileChoice } from '../../device-tile-choice/use-tile-choice.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { useServer, type ServerContextValue } from '../ServerProvider.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

interface Seen {
  choice: TileChoiceState | null
  server: ServerContextValue | null
}

const seen: Seen = { choice: null, server: null }

function Probe(): null {
  const choice = useTileChoice(FAN_ID, { admin: useIsAdmin() })
  const server = useServer()
  useEffect(() => {
    seen.choice = choice
    seen.server = server
  })
  return null
}

const HUB_CONFIG = { id: 'http://hub.test:8080', label: 'hub', serverUrl: 'http://hub.test:8080' }

const asked = (): number => hubCalls().filter((call) => call.path === 'deviceTiles.getTileChoice').length

async function signIn(token: string): Promise<void> {
  await act(async () => {
    await seen.server?.save(HUB_CONFIG, { token, refreshToken: null })
  })
}

afterEach(() => {
  cleanup()
  seen.choice = null
  seen.server = null
})

describe('a session change and the tile choice an administrator read', () => {
  it('shows a viewer who signs in next nothing, and asks nothing for him', async () => {
    const session = { user: 'a', admin: true }
    mountScreen(React.createElement(Probe), {
      hub: {
        'auth.me': (): unknown => ({ id: session.user, username: session.user, isAdmin: session.admin }),
        'deviceTiles.getTileChoice': fanOptions(),
      },
    })
    await signIn('token-a')
    await vi.waitFor(() => expect(seen.choice?.kind).toBe('offered'))
    const before = asked()
    session.user = 'b'
    session.admin = false
    await signIn('token-b')
    await vi.waitFor(() => expect(seen.choice?.kind).toBe('pending'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(seen.choice?.kind).toBe('pending')
    expect(asked()).toBe(before)
  })

  it('keeps another administrator pending until the hub answers him', async () => {
    const session = { user: 'a' }
    mountScreen(React.createElement(Probe), {
      hub: {
        'auth.me': (): unknown => ({ id: session.user, username: session.user, isAdmin: true }),
        // B's answer never arrives: whatever is shown after the switch is "pending" or a leftover.
        'deviceTiles.getTileChoice': (): unknown => (session.user === 'b' ? new Promise(() => undefined) : fanOptions()),
      },
    })
    await signIn('token-a')
    await vi.waitFor(() => expect(seen.choice?.kind).toBe('offered'))
    session.user = 'b'
    await signIn('token-b')
    await vi.waitFor(() => expect(seen.choice?.kind).toBe('pending'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(seen.choice?.kind).toBe('pending')
  })
})
