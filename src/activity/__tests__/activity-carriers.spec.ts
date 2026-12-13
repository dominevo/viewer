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
import { ShellAppTile } from '../../apps/ShellAppTile.js'
import { ActivityHaloOverlay } from '../ActivityHalo.js'
import { useActivitySignals } from '../use-activity-signals.js'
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

describe('the app tile carries the Activity state', () => {
  it('shows the running count on the phone tile, and not on the rail avatar', async () => {
    const phone = mountScreen(React.createElement(ShellAppTile))
    expect(phone.getByTestId('shell-app-tile').textContent).not.toContain('1')
    await act(async () => runningJob())
    expect(phone.getByTestId('shell-app-tile').textContent).toContain('1')
    cleanup()
    const rail = mountScreen(React.createElement(ShellAvatarButton))
    expect(rail.getByTestId('shell-avatar-button').textContent).not.toContain('1')
  })
})

describe('the app tile draws no progress ring', () => {
  const circles = (root: HTMLElement): number => root.querySelectorAll('[data-testid="stub-Circle"]').length

  it('a running job adds the count, not a ring (a square has no ring form)', async () => {
    const tile = mountScreen(React.createElement(ShellAppTile))
    const before = circles(tile.getByTestId('shell-app-tile'))
    await act(async () => runningJob())
    expect(tile.getByTestId('shell-app-tile').textContent).toContain('1')
    expect(circles(tile.getByTestId('shell-app-tile'))).toBe(before)
  })

  it('the control: the same overlay WITH its default ring does draw one', async () => {
    const Overlay = ({ ring }: { readonly ring: boolean }): React.JSX.Element => {
      const signals = useActivitySignals(false)
      return React.createElement(ActivityHaloOverlay, { size: 34, signals, ring })
    }
    await act(async () => runningJob())
    const withRing = mountScreen(React.createElement(Overlay, { ring: true }))
    const drawn = circles(withRing.container)
    cleanup()
    const noRing = mountScreen(React.createElement(Overlay, { ring: false }))
    expect(drawn).toBeGreaterThan(circles(noRing.container))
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

  it('is wired under the apps, above the rows', () => {
    const sheet = read('apps/ShellSheet.tsx')
    expect(sheet.indexOf('shell-sheet-apps')).toBeLessThan(sheet.indexOf('<ActivitySection />'))
    expect(sheet.indexOf('<ActivitySection />')).toBeLessThan(sheet.indexOf('shell-sheet-rows'))
  })
})

describe('the wiring', () => {
  it('the rail carries the Activity button above the avatar; the top bar no longer carries one', () => {
    const rail = read('apps/ShellRail.tsx')
    expect(rail.indexOf('<ActivityButton')).toBeGreaterThan(-1)
    expect(rail.indexOf('<ActivityButton')).toBeLessThan(rail.indexOf('<ShellAvatarButton'))
    expect(read('shell/ShellTopBar.tsx')).not.toContain('ActivityButton')
  })

  it('the ring, badge and dot are drawn once, in ActivityHalo', () => {
    expect(read('activity/ActivityButton.tsx')).not.toContain('<ActivityRing')
    expect(read('apps/ShellAppTile.tsx')).toContain('ActivityHaloOverlay')
  })
})
