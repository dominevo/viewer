/**
 * @vitest-environment jsdom
 *
 * ShareIntakeBridge (planning#1577): the start of the app is the only moment that deletes what a killed app left, and
 * this is the only place that asks for it. Both sweeps are exported and tested by themselves, so only a mount sees a lost call.
 */
import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ temporary: vi.fn(async () => undefined), inboxes: vi.fn(async () => undefined) }))
vi.mock('../../plugins/kit-share-temporary.js', () => ({ sweepTemporaryShares: calls.temporary }))
vi.mock('../share-inbox.js', () => ({ purgeExpiredInboxes: calls.inboxes }))
vi.mock('../share-native.js', () => ({ consumeShareIntent: async () => null, onShareInbox: () => () => undefined }))

import { setTestPlatform } from '../../testing/platform-control.js'
import { ShareIntakeBridge } from '../ShareIntakeBridge.js'

beforeEach(() => {
  calls.temporary.mockClear()
  calls.inboxes.mockClear()
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('the start of the app', () => {
  it.each(['ios', 'android'] as const)('deletes the copies and the inboxes a killed app left: %s', (os) => {
    setTestPlatform(os)
    render(React.createElement(ShareIntakeBridge))
    expect(calls.temporary).toHaveBeenCalledOnce()
    expect(calls.inboxes).toHaveBeenCalledOnce()
  })

  it('has nothing to delete in a browser', () => {
    setTestPlatform('web')
    render(React.createElement(ShareIntakeBridge))
    expect(calls.temporary).not.toHaveBeenCalled()
    expect(calls.inboxes).not.toHaveBeenCalled()
  })
})
