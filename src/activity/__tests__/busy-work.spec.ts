/** @vitest-environment jsdom
 *
 * "Restart now" never cuts a call, a download or a running activity, and the background check of the apps waits for them (planning#909).
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { audioOwners } from '../../audio/audio-owners.js'
import { beginWork, whileWorking } from '../../lib/running-work.js'
import { mountScreen } from '../../testing/mount.js'
import { useActivityStore } from '../activity-instance.js'
import { isPersonBusy, restartBlocker } from '../busy-work.js'
import { useRestartForUpdate } from '../use-restart-for-update.js'

const reload = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../../lib/reload-runtime.js', () => ({ reloadRuntimeForUpdate: reload, beforeRuntimeReload: () => undefined }))

const job = { kind: 'job', id: 'j', createdAt: 0, seen: true, jobKind: 'face-assign', title: 'x', state: 'running', progress: null, startedAt: 0, finishedAt: null, summary: null, error: null, interrupted: false, dismissed: false } as const
const exported = { kind: 'export', id: 'e', createdAt: 0, seen: true, deviceId: 1, cameraName: 'c', exportId: 'e', fromMs: 0, toMs: 1, state: 'rendering', progressPct: null, error: null } as const

beforeEach(() => {
  reload.mockClear()
  useActivityStore.setState({ items: [] })
})
afterEach(() => {
  cleanup()
  useActivityStore.setState({ items: [] })
})

describe('what a restart would cut', () => {
  it('a call, the intercom and the walkie; a picture with sound is not one', () => {
    for (const kind of ['call', 'intercom', 'walkie'] as const) {
      const end = audioOwners.claim(kind)
      expect(restartBlocker()).toBe('call')
      end()
    }
    const end = audioOwners.claim('live')
    expect(restartBlocker()).toBeNull()
    expect(isPersonBusy()).toBe(true)
    end()
    expect(isPersonBusy()).toBe(false)
  })
  it('a file being fetched, until it ended or failed', async () => {
    let fail: (e: Error) => void = () => undefined
    const work = whileWorking('download', () => new Promise<void>((_r, reject) => { fail = reject }))
    expect(restartBlocker()).toBe('download')
    fail(new Error('gone'))
    await expect(work).rejects.toThrow('gone')
    expect(restartBlocker()).toBeNull()
  })
  it('a job of this phone; an export goes on at the hub, and only holds the background check back', () => {
    useActivityStore.setState({ items: [job] })
    expect(restartBlocker()).toBe('job')
    useActivityStore.setState({ items: [exported] })
    expect(restartBlocker()).toBeNull()
    expect(isPersonBusy()).toBe(true)
    useActivityStore.setState({ items: [{ ...exported, state: 'ready' }] })
    expect(isPersonBusy()).toBe(false)
  })
  it('a picture with no sound holds the background check back too', () => {
    const end = beginWork('video')
    expect(isPersonBusy()).toBe(true)
    end()
    expect(isPersonBusy()).toBe(false)
  })
})

describe('Restart now', () => {
  it('is refused with the reason while a call is on, and goes ahead after it', async () => {
    const restart: { run: () => Promise<void> } = { run: async () => undefined }
    const Probe = (): null => { restart.run = useRestartForUpdate(); return null }
    const view = mountScreen(React.createElement(Probe), { hub: {} })
    const end = audioOwners.claim('call')
    await act(() => restart.run())
    expect(reload).not.toHaveBeenCalled()
    expect(view.getByText(/call or intercom is in progress/)).toBeTruthy()
    end()
    await act(() => restart.run())
    expect(reload).toHaveBeenCalledWith('activity')
  })
})
