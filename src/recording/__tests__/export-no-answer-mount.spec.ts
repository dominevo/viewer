/**
 * @vitest-environment jsdom
 *
 * An export asked for while the connection drops, over the real hooks: asking twice makes two files, so both the
 * timeline's Save and the clip picker say what is known, and the exports are read again.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { useQuery } from '@tanstack/react-query'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIP_SOURCE_ANALYTICS, type Clip } from '../../clips/clip-model.js'
import { useClipExport, type UseClipExport } from '../../clips/use-clip-export.js'
import { ClipExportModal } from '../../components/camera/theater/ClipExportModal.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { useRunExport, type RunExport } from '../use-run-export.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const UNKNOWN = 'Connection lost: it is not known whether the command was carried out. Check before trying again.'
const CASES = [
  ['whose outcome is not known', new CommandOutcomeUnknownError(), UNKNOWN, 2],
  ['that was never sent', new HubNotConnectedError(), 'Not connected: the command was not sent.', 1],
] as const

const CLIP: Clip = {
  clipId: 'rec:101:1000',
  deviceId: 101,
  startMs: 1000,
  endMs: 9000,
  sourceId: CLIP_SOURCE_ANALYTICS,
  kind: 'motion',
  playback: { kind: 'recorded', deviceId: 101 },
}

/** Counts how often a list of exports on screen is read. */
let reads = 0
function useExportsList(): void {
  useQuery({
    queryKey: ['v2', 'exports', 'probe'],
    queryFn: () => {
      reads += 1
      return reads
    },
  })
}

const hubFailing = (error: Error): Record<string, unknown> => ({
  'recordingExport.createExport': () => {
    throw error
  },
})

beforeEach(() => {
  reads = 0
  setTestPlatform('web')
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('an export', () => {
  it.each(CASES)('from the timeline %s says so', async (_what, error, words, expected) => {
    const current: { run: RunExport['run'] | null } = { run: null }
    function Harness(): null {
      useExportsList()
      const { run } = useRunExport(101, 'Camera 1')
      React.useEffect(() => {
        current.run = run
      })
      return null
    }
    mountScreen(React.createElement(Harness), { hub: hubFailing(error) })
    await waitFor(() => expect(reads).toBe(1))
    await act(async () => {
      await current.run?.({
        action: 'export',
        input: { deviceId: 101, profile: 'high', fromMs: 1000, toMs: 9000, options: { includeAudio: true, maxLifeMs: 1000, deleteAfterDownload: false } },
      })
    })
    expect(await screen.findByText(words)).toBeTruthy()
    await waitFor(() => expect(reads).toBe(expected))
  })

  it.each(CASES)('from the clip picker %s says so, and not that it failed', async (_what, error, words) => {
    const current: { start: UseClipExport['startRecorded'] | null } = { start: null }
    function Harness(): React.ReactElement {
      const { startRecorded, phase } = useClipExport('Camera 1')
      React.useEffect(() => {
        current.start = startRecorded
      })
      return React.createElement(ClipExportModal, { visible: true, options: [], phase, onPick: vi.fn(), onClose: vi.fn() })
    }
    mountScreen(React.createElement(Harness), { hub: hubFailing(error) })
    await act(async () => current.start?.(CLIP))
    expect(await screen.findByText(words)).toBeTruthy()
    expect(screen.queryByText(/export failed/i)).toBeNull()
  })
})
