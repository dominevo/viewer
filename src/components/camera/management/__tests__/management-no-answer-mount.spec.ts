/**
 * @vitest-environment jsdom
 *
 * The four destructive commands of the Storage and Events panels, mounted against a stub hub: one that failed says so
 * and never reports an amount, and one that really removed nothing still reads as zero.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { EventsManagementPanel } from '../EventsManagementPanel.js'
import { StorageManagementPanel } from '../StorageManagementPanel.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

interface Command {
  readonly panel: typeof StorageManagementPanel | typeof EventsManagementPanel
  readonly path: string
  /** The panel's row, then the button of the dialog it opens. */
  readonly row: string
  /** The read the panel draws, asked again after the command. */
  readonly read: string
  readonly zero: unknown
  readonly zeroText: string
  /** What a claimed amount looks like. */
  readonly amount: RegExp
}

const NO_FOOTAGE = { floorMs: null, deletedBuckets: 0, reclaimedBytes: 0 }
const NO_EVENTS = { motion: 0, object: 0, audio: 0 }
const STORAGE = { panel: StorageManagementPanel, read: 'recordingArchive.getStorageUsage', zero: NO_FOOTAGE, zeroText: 'Reclaimed — (0 segments).', amount: /^Reclaimed/ }
const EVENTS = { panel: EventsManagementPanel, read: 'pipelineAnalytics.getEventStoreFootprint', zero: NO_EVENTS, zeroText: 'Deleted 0 events.', amount: /^Deleted/ }
const COMMANDS: readonly Command[] = [
  { ...STORAGE, path: 'recordingArchive.pruneFootage', row: 'Apply retention now' },
  { ...STORAGE, path: 'recordingArchive.deleteFootprint', row: 'Delete' },
  { ...EVENTS, path: 'pipelineAnalytics.pruneEvents', row: 'Prune' },
  { ...EVENTS, path: 'pipelineAnalytics.deleteDeviceEvents', row: 'Delete all events for this camera' },
]

const FAILURES: readonly (readonly [string, Error, string])[] = [
  ['was never sent', new HubNotConnectedError(), 'Not connected: the command was not sent.'],
  ['got no answer', new CommandOutcomeUnknownError(), 'Connection lost: it is not known whether the command was carried out. Check before trying again.'],
  ['was refused', new Error('the disk is read-only'), 'the disk is read-only'],
]

const readsOf = (path: string): number => hubCalls().filter((call) => call.path === path).length

async function run(command: Command, answer: () => unknown): Promise<void> {
  mountScreen(
    React.createElement(command.panel, { deviceId: 101, cameraName: 'Camera 1', onBack: vi.fn(), onClose: vi.fn() }),
    { hub: { [command.path]: answer, [command.read]: { devices: [], locations: [] } } },
  )
  await waitFor(() => expect(readsOf(command.read)).toBe(1))
  fireEvent.click(screen.getByText(command.row))
  const dialog = await screen.findByRole('alert')
  await act(async () => {
    fireEvent.click(within(dialog).getByText(command.row))
  })
}

describe.each(COMMANDS)('$path', (command) => {
  afterEach(cleanup)

  it.each(FAILURES)('a command that %s says so, and reports no amount', async (_what, error, words) => {
    await run(command, () => {
      throw error
    })
    expect(await screen.findByText(words)).toBeTruthy()
    expect(screen.queryByText(command.amount)).toBeNull()
  })

  it('reads the figures again after a command whose outcome is not known', async () => {
    await run(command, () => {
      throw new CommandOutcomeUnknownError()
    })
    await waitFor(() => expect(readsOf(command.read)).toBe(2))
  })

  it('an answer the app cannot read is said in the language of the app, never as a developer line', async () => {
    await run(command, () => 'garbled')
    expect(await screen.findByText('The hub answered, but its answer could not be read. Check before trying again.')).toBeTruthy()
    expect(screen.queryByText(/unreadable/)).toBeNull()
  })

  it('an answer of zero reads as zero', async () => {
    await run(command, () => command.zero)
    expect(await screen.findByText(command.zeroText)).toBeTruthy()
  })
})
