/**
 * @vitest-environment jsdom
 *
 * A target's test and its discovered options with no connection: the row's one line holds the short words, and the
 * options, which are a read, never speak of a command.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TargetForm } from '../../../components/notifications/TargetForm.js'
import { TargetKindSchema } from '../../../data/notification-center.js'
import { mountScreen } from '../../../testing/mount.js'
import { instanceRows } from '../../../testing/nc-target-rows.js'
import { SnoozeTab } from '../SnoozeTab.js'
import { TargetsTab } from '../TargetsTab.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

const ROW = instanceRows([{ id: 't1', name: 'Phone', kind: 'pushover', enabled: true, config: {} }])
const UNKNOWN = 'Connection lost: it is not known whether the command was carried out. Check before trying again.'

const fail = (error: Error) => (): never => {
  throw error
}

describe('a target', () => {
  it.each([
    [new HubNotConnectedError(), 'Not sent'],
    [new CommandOutcomeUnknownError(), 'Outcome unknown'],
  ])('a test with no answer fits its one line (%s)', async (error, words) => {
    mountScreen(React.createElement(TargetsTab), {
      hub: {
        'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
        'integrationInstances.listInstances': ROW,
        'integrationInstances.getInstance': ROW[0],
        'integrationInstances.testInstance': fail(error),
        'addons.custom': { kinds: [] },
      },
    })
    fireEvent.click(await screen.findByText('Send test'))
    expect(await screen.findByText(words)).toBeTruthy()
  })

  it('options that could not be read are not a command', async () => {
    const kind = TargetKindSchema.parse({
      kind: 'voice',
      label: 'Voice',
      icon: 'speaker',
      addonId: 'notifiers',
      configSchema: {
        sections: [
          { id: 's', title: 'S', fields: [{ type: 'select', key: 'speaker', label: 'Speaker', options: [], discoverOptions: { kind: 'voice', dependsOn: [] } }] },
        ],
      },
      supportsDiscovery: true,
      caps: { attachments: { mediaTypes: [], mode: 'url', max: 0 }, actions: 0, levels: [], format: ['text'], clickUrl: false, sound: false, ttl: false, bodyMaxLen: 200 },
    })
    mountScreen(React.createElement(TargetForm, { kind, target: null, onSaved: vi.fn(), onCancel: vi.fn() }), {
      hub: { 'auth.me': { id: 'u1', username: 'operator', isAdmin: true }, 'notificationOutput.discoverTargets': fail(new CommandOutcomeUnknownError()) },
    })
    expect(await screen.findByText(/Not connected to the hub/, undefined, { timeout: 3000 })).toBeTruthy()
    expect(screen.queryByText(/command/)).toBeNull()
  })
})

describe('a snooze', () => {
  it('with no answer says it may be open, and reads the list again', async () => {
    let reads = 0
    mountScreen(React.createElement(SnoozeTab), {
      hub: {
        'auth.me': { id: 'u1', username: 'operator', isAdmin: true },
        'addons.custom': (input?: unknown): unknown => {
          const action = typeof input === 'object' && input !== null && 'action' in input ? input.action : undefined
          if (action === 'nc.listSnoozes') {
            reads += 1
            return { snoozes: [] }
          }
          if (action === 'nc.createSnooze') throw new CommandOutcomeUnknownError()
          return { rules: [] }
        },
      },
    })
    const button = await screen.findByText('30 min')
    await vi.waitFor(() => expect(reads).toBe(1))
    fireEvent.click(button)
    expect(await screen.findByText(UNKNOWN)).toBeTruthy()
    await vi.waitFor(() => expect(reads).toBe(2))
  })
})
