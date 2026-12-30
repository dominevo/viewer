/**
 * @vitest-environment jsdom
 *
 * A player that is a tile (`isTile`, planning#1696) keeps no screen awake and is not the camera's talk target.
 * Every other player does both, as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { getEmbedChannel } from '../embed-channel.js'
import { LiveView } from '../LiveView.web.js'

const wakeLock = vi.hoisted(() => ({ asked: [] as boolean[] }))
vi.mock('../use-screen-wake-lock.js', () => ({
  useScreenWakeLock: (isWanted = true) => {
    wakeLock.asked.push(isWanted)
  },
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  wakeLock.asked = []
})

describe('the web player', () => {
  it('of a camera page holds the screen and is the talk target', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 7 }))
    expect(new Set(wakeLock.asked)).toEqual(new Set([true]))
    expect(getEmbedChannel(7)).toBeDefined()
  })

  it('of a tile does neither', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 8, isTile: true }))
    expect(new Set(wakeLock.asked)).toEqual(new Set([false]))
    expect(getEmbedChannel(8)).toBeUndefined()
  })

  it('a tile does not take the talk target from the camera page', () => {
    mountScreen(React.createElement(LiveView, { deviceId: 9 }))
    const page = getEmbedChannel(9)
    mountScreen(React.createElement(LiveView, { deviceId: 9, isTile: true }))
    expect(getEmbedChannel(9)).toBe(page)
  })
})
