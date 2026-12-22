/**
 * @vitest-environment jsdom
 *
 * planning#1466 — an answered call holds the app's audio until the screen goes; a screen opened by hand is not a call.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { audioOwners } from '../../live/audio-owners.js'
import { noteAnsweredCall } from '../../call/answered-ring.js'
import { CallScreen } from '../CallScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

describe('CallScreen audio claim', () => {
  it('holds a call claim from the answer until the screen unmounts', () => {
    noteAnsweredCall('call-1')
    const view = mountScreen(React.createElement(CallScreen, { deviceId: 101, callId: 'call-1' }))
    expect(audioOwners.held()).toContain('call')
    view.unmount()
    expect(audioOwners.isBusy()).toBe(false)
  })

  it('holds no call claim for a screen that is not an answered call', () => {
    mountScreen(React.createElement(CallScreen, { deviceId: 101 }))
    expect(audioOwners.held()).not.toContain('call')
  })
})
