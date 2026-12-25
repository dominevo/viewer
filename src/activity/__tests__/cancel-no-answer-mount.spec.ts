/**
 * @vitest-environment jsdom
 *
 * Cancelling a hub job while the connection drops: the job may have stopped, so it is not said that it could not be.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { useActivityList, type ActivityListState } from '../use-activity-list.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

const JOB = { jobId: 'j1', kind: 'adoption', titleKey: '', state: 'running', createdAt: 1, cancellable: true }

describe('a cancel', () => {
  it.each([
    [new CommandOutcomeUnknownError(), 'Outcome unknown', 'Connection lost: it is not known whether the command was carried out. Check before trying again.'],
    [new HubNotConnectedError(), 'Could not cancel', 'Not connected: the command was not sent.'],
    [new Error('boom'), 'Could not cancel', 'The job could not be cancelled.'],
  ])('that got no answer says what is known (%s)', async (error, title, words) => {
    setTestPlatform('web')
    const list: { current: ActivityListState | null } = { current: null }
    function Harness(): null {
      const now = useActivityList(true, vi.fn())
      React.useEffect(() => {
        list.current = now
      })
      return null
    }
    mountScreen(React.createElement(Harness), {
      hub: {
        'jobs.getSummary': { running: 1, unseenFinished: 0 },
        'jobs.list': [JOB],
        'jobs.cancel': () => {
          throw error
        },
      },
    })
    await waitFor(() => expect(list.current?.listed).toHaveLength(1))
    await act(async () => list.current?.clearItem('hub:j1'))
    expect(await screen.findByText(words)).toBeTruthy()
    expect(screen.getByText(title)).toBeTruthy()
  })
})
