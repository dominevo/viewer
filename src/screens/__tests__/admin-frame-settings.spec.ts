/**
 * @vitest-environment jsdom
 *
 * Framed by the admin UI the admin owns the session and the hub (planning#1055): the settings
 * offer no copy-from-another-hub rows and no "sign out everywhere".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import { setAdminFrameForTest } from '../../shell/admin-frame.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { SettingsLevelsSection } from '../settings/SettingsLevelsSection.js'
import { ActiveSessionsSection } from '../account/sign-in/ActiveSessionsSection.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../app/ServerProvider.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../app/ServerProvider.js')>()
  return {
    ...original,
    useServer: () => ({
      ...original.useServer(),
      server: { id: 'a', label: 'Hub A', serverUrl: 'https://a.test' },
      servers: [
        { id: 'a', label: 'Hub A', serverUrl: 'https://a.test', signedIn: true },
        { id: 'b', label: 'Hub B', serverUrl: 'https://b.test', signedIn: true },
      ],
    }),
  }
})

const HUB = {
  'auth.listOwnSessions': [
    { id: 'ls_me', userId: 'u1', method: 'handoff', refreshable: true, createdAt: 1, lastUsedAt: 30, expiresAt: 99, client: 'Dominevo/1 CFNetwork/1568 Darwin/24.1.0', ip: '10.0.0.5', current: true },
  ],
}

beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  setAdminFrameForTest(null)
})

describe('settings in the admin frame', () => {
  it('copy-from-other-hub rows: offered outside the frame, absent in it', () => {
    setAdminFrameForTest(false)
    expect(mountScreen(React.createElement(SettingsLevelsSection)).queryByText(/Copy from/)).not.toBeNull()
    cleanup()
    setAdminFrameForTest(true)
    expect(mountScreen(React.createElement(SettingsLevelsSection)).queryByText(/Copy from/)).toBeNull()
  })

  it('"Sign out everywhere": offered outside the frame, absent in it', async () => {
    setAdminFrameForTest(false)
    const open = mountScreen(React.createElement(ActiveSessionsSection), { hub: HUB })
    await waitFor(() => expect(open.queryByText('Sign out everywhere')).not.toBeNull())
    cleanup()
    setAdminFrameForTest(true)
    const framed = mountScreen(React.createElement(ActiveSessionsSection), { hub: HUB })
    await waitFor(() => expect(framed.queryByText('Active sessions')).not.toBeNull())
    expect(framed.queryByText('Sign out everywhere')).toBeNull()
  })

  it('the last session row closes the section (no divider) once the sign-out row is hidden', async () => {
    const dividerOf = (view: ReturnType<typeof mountScreen>): string =>
      getComputedStyle(view.getByTestId('session-ls_me')).borderBottomWidth
    setAdminFrameForTest(false)
    const open = mountScreen(React.createElement(ActiveSessionsSection), { hub: HUB })
    await waitFor(() => expect(open.queryByTestId('session-ls_me')).not.toBeNull())
    expect(dividerOf(open)).toBe('1px')
    cleanup()
    setAdminFrameForTest(true)
    const framed = mountScreen(React.createElement(ActiveSessionsSection), { hub: HUB })
    await waitFor(() => expect(framed.queryByTestId('session-ls_me')).not.toBeNull())
    expect(dividerOf(framed)).toBe('0px')
  })
})
