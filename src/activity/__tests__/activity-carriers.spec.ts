/**
 * @vitest-environment jsdom
 *
 * Where the Activity centre lives: the phone avatar carries its state, the shell sheet holds its
 * list at the top (phone only), the rail carries its button in every app.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent } from '@testing-library/react'

import { mountScreen } from '../../testing/mount.js'
import { sheetHasActivity } from '../../apps/shell-model.js'
import { ShellAvatarButton } from '../../apps/ShellAvatarButton.js'
import { useActivityStore } from '../activity-instance.js'
import { finishJob, queuedJob, startJob } from '../activity-jobs.js'
import { ActivitySection, ACTIVITY_SECTION_TEST_ID } from '../ActivitySection.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

afterEach(() => {
  cleanup()
  useActivityStore.setState({ items: [] })
})

const runningJob = (): void => {
  const queued = queuedJob({ id: 'job:1', jobKind: 'face-assign', title: 'Export', now: Date.now() })
  useActivityStore.setState({ items: startJob([queued], 'job:1', Date.now()) })
}

describe('the avatar carries the Activity state', () => {
  it('shows the running count on the phone avatar, and not on the rail avatar', async () => {
    const phone = mountScreen(React.createElement(ShellAvatarButton, { kind: 'full' }))
    expect(phone.getByTestId('shell-avatar-button').textContent).not.toContain('1')
    await act(async () => runningJob())
    expect(phone.getByTestId('shell-avatar-button').textContent).toContain('1')
    cleanup()
    const rail = mountScreen(React.createElement(ShellAvatarButton, { kind: 'account' }))
    expect(rail.getByTestId('shell-avatar-button').textContent).not.toContain('1')
  })
})

describe('the shell sheet\'s Activity section', () => {
  it('is only for the phone sheet', () => {
    expect(sheetHasActivity('full')).toBe(true)
    expect(sheetHasActivity('account')).toBe(false)
  })

  it('is absent while the centre is empty and lists the rows once there is something', async () => {
    const view = mountScreen(React.createElement(ActivitySection))
    expect(view.queryByTestId(ACTIVITY_SECTION_TEST_ID)).toBeNull()
    await act(async () => runningJob())
    expect(view.getByTestId(ACTIVITY_SECTION_TEST_ID)).toBeTruthy()
  })

  it('runs a row action: removing a finished job dismisses it in the store', async () => {
    const queued = queuedJob({ id: 'job:9', jobKind: 'face-assign', title: 'Export', now: Date.now() })
    const running = startJob([queued], 'job:9', Date.now())
    useActivityStore.setState({ items: finishJob(running, 'job:9', { summary: 'ok', error: null }, Date.now()) })
    const view = mountScreen(React.createElement(ActivitySection))
    expect(view.getByTestId(ACTIVITY_SECTION_TEST_ID)).toBeTruthy()
    await act(async () => {
      fireEvent.click(view.getByLabelText('Remove from list'))
    })
    expect(useActivityStore.getState().items.every((item) => item.kind !== 'job' || item.dismissed)).toBe(true)
  })

  it('is wired at the top of the sheet, above the apps', () => {
    const sheet = read('apps/ShellSheet.tsx')
    expect(sheet.indexOf('<ActivitySection />')).toBeGreaterThan(-1)
    expect(sheet.indexOf('<ActivitySection />')).toBeLessThan(sheet.indexOf('shell-sheet-apps'))
  })
})

describe('the wiring', () => {
  it('the rail carries the Activity button above the avatar; the home bar no longer carries one', () => {
    const rail = read('apps/ShellRail.tsx')
    expect(rail.indexOf('<ActivityButton')).toBeGreaterThan(-1)
    expect(rail.indexOf('<ActivityButton')).toBeLessThan(rail.indexOf('<ShellAvatarButton'))
    expect(read('navigation/HomeBar.tsx')).not.toContain('ActivityButton')
  })

  it('the ring, badge and dot are drawn once, in ActivityHalo', () => {
    expect(read('activity/ActivityButton.tsx')).not.toContain('<ActivityRing')
    expect(read('apps/ShellAvatarButton.tsx')).toContain('ActivityHaloOverlay')
  })
})
