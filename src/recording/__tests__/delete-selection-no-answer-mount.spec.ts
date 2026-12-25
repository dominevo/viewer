/**
 * @vitest-environment jsdom
 *
 * Delete of a selected stretch over several cameras, through the real hook: a camera whose command failed does not stop
 * the others, and the notice says what is known about all of them together.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { usePlaybackMachine, type PlaybackMachine } from '@dominevo/ui-library/playback'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useIsAdmin } from '../../data/use-me.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { useScopeExportSelection, type ExportSelectionBinding } from '../use-export-selection.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const FROM = Date.parse('2026-09-07T10:00:00Z')
const TO = Date.parse('2026-09-07T10:05:00Z')
const TARGETS = [
  { deviceId: 101, name: 'Camera 1' },
  { deviceId: 102, name: 'Camera 2' },
] as const
const SINK = { scrubStart: vi.fn(), scrubTo: vi.fn(), scrubCommit: vi.fn(), seek: vi.fn(), goLive: vi.fn() }

const NOT_SENT = 'Not connected: the command was not sent.'
const UNKNOWN = 'Connection lost: it is not known whether the command was carried out. Check before trying again.'
const UNREADABLE = 'The hub answered, but its answer could not be read. Check before trying again.'
const FAILED = 'The recording could not be deleted.'
const DELETED = { deletedBuckets: 2, reclaimedBytes: 4096 }

interface Live {
  readonly playback: PlaybackMachine
  readonly selection: ExportSelectionBinding
  readonly isAdmin: boolean
}
const live: { current: Live | null } = { current: null }

function Harness(): null {
  const playback = usePlaybackMachine(SINK)
  const selection = useScopeExportSelection(TARGETS, playback)
  const isAdmin = useIsAdmin()
  React.useEffect(() => {
    live.current = { playback, selection, isAdmin }
  }, [playback, selection, isAdmin])
  return null
}

/** Deletes the stretch from both cameras; `answers` in the order the hub is asked. */
async function deleteFrom(answers: readonly unknown[]): Promise<void> {
  const left = [...answers]
  mountScreen(React.createElement(Harness), {
    hub: {
      'auth.me': { id: 'u1', username: 'op', isAdmin: true },
      'recordingArchive.deleteFootprint': () => {
        const answer = left.shift()
        if (answer instanceof Error) throw answer
        return answer
      },
    },
  })
  await waitFor(() => expect(live.current?.isAdmin).toBe(true))
  act(() => live.current?.playback.seek(TO, 'timeline'))
  act(() => live.current?.selection.onBegin('delete'))
  act(() => live.current?.selection.onSave({ fromMs: FROM, toMs: TO, durationMs: TO - FROM }, 'covered'))
  const dialog = await screen.findByRole('alert')
  await act(async () => {
    fireEvent.click(within(dialog).getByText('Delete'))
  })
}

const asked = (): number => hubCalls().filter((call) => call.path === 'recordingArchive.deleteFootprint').length

describe('deleting a stretch of several cameras', () => {
  afterEach(() => {
    cleanup()
    live.current = null
  })

  it.each([
    ['one with no answer, one done', [new CommandOutcomeUnknownError(), DELETED], UNKNOWN],
    ['one with no answer, one never sent', [new CommandOutcomeUnknownError(), new HubNotConnectedError()], UNKNOWN],
    ['one with an answer that cannot be read, one done', ['odd', DELETED], UNREADABLE],
    ['none sent', [new HubNotConnectedError(), new HubNotConnectedError()], NOT_SENT],
    // "Not sent" alone would hide that the first one is gone.
    ['one done, one never sent', [DELETED, new HubNotConnectedError()], FAILED],
    ['one refused, one done', [new Error('refused'), DELETED], FAILED],
  ])('%s', async (_what, answers, words) => {
    await deleteFrom(answers)
    expect(await screen.findByText(words)).toBeTruthy()
    expect(asked()).toBe(2)
  })

  it('both done says how much was freed', async () => {
    await deleteFrom([DELETED, DELETED])
    expect(await screen.findByText(/^Deleted .* freed\.$/)).toBeTruthy()
  })
})
