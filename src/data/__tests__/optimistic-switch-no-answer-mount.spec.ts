/**
 * @vitest-environment jsdom
 *
 * A switch flipped while the connection drops. Nobody knows whether the hub took it, so the value it goes back to is
 * only a stand-in: the switch ends on what the hub says, also when it can be asked only after the connection is back.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { useQueryClient } from '@tanstack/react-query'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { ptzAutotrackKey } from '../ptz-autotrack.js'
import { useCameraSwitches, useSetCameraSwitch } from '../use-camera-switches.js'
import { usePtzAutotrack } from '../use-ptz-autotrack.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

interface Shown {
  readonly value: boolean | null
  readonly turnOn: () => Promise<unknown>
}
interface Subject {
  readonly name: string
  readonly read: string
  readonly write: string
  readonly answer: (on: boolean) => unknown
  readonly useShown: () => Shown
}

function useRecordingSwitch(): Shown {
  const group = useCameraSwitches(101)
  const set = useSetCameraSwitch(101)
  return {
    value: group.data?.switches[0]?.enabled ?? null,
    turnOn: () => set.mutateAsync({ switchId: 'recording', enabled: true }),
  }
}

function useAutotrackSwitch(): Shown {
  const autotrack = usePtzAutotrack(101, true)
  return { value: autotrack.value, turnOn: () => autotrack.setEnabled(true) }
}

const SUBJECTS: readonly Subject[] = [
  {
    name: 'a camera switch',
    read: 'pipelineOrchestrator.getCameraSwitches',
    write: 'pipelineOrchestrator.setCameraSwitch',
    answer: (on) => ({
      deviceId: 101,
      fetchedAt: 1_770_000_000_000,
      switches: [
        { id: 'recording', label: 'Recording', costWhenOff: 'Nothing is recorded.', authority: 'recording', available: true, unavailableReason: null, enabled: on, warning: null },
      ],
    }),
    useShown: useRecordingSwitch,
  },
  {
    name: 'the autotrack switch',
    read: 'ptzAutotrack.getStatus',
    write: 'ptzAutotrack.setEnabled',
    answer: (on) => ({ enabled: on }),
    useShown: useAutotrackSwitch,
  },
]

const reads = (subject: Subject): number => hubCalls().filter((call) => call.path === subject.read).length

describe.each(SUBJECTS)('$name', (subject) => {
  const shown: { current: Shown | null } = { current: null }
  const redraw: { current: () => void } = { current: () => undefined }
  /** What the hub holds, and whether it can be reached. */
  let on = false
  let reachable = true

  function Harness(): null {
    const now = subject.useShown()
    const [, bump] = React.useReducer((n: number) => n + 1, 0)
    React.useEffect(() => {
      shown.current = now
      redraw.current = bump
    })
    return null
  }

  /** Turns it on; the command reaches the hub or not, and `error` is all the app learns. */
  async function turnOn(taken: boolean, error: Error, dropped: boolean): Promise<void> {
    mountScreen(React.createElement(Harness), {
      hub: {
        [subject.read]: () => {
          if (!reachable) throw new Error('socket closed')
          return subject.answer(on)
        },
        [subject.write]: () => {
          on = taken
          reachable = !dropped
          throw error
        },
      },
    })
    await waitFor(() => expect(shown.current?.value).toBe(false))
    await act(async () => {
      await shown.current?.turnOn().catch(() => undefined)
    })
  }

  function connection(state: string): void {
    setStubConnection({ state })
    act(() => redraw.current())
  }

  beforeEach(() => {
    on = false
    reachable = true
  })
  afterEach(() => {
    cleanup()
    resetStubConnection()
  })

  it('ends on what the hub holds when the lost command had run', async () => {
    await turnOn(true, new CommandOutcomeUnknownError(), false)
    await waitFor(() => expect(shown.current?.value).toBe(true))
  })

  it('asks again once the connection is back, when the hub could not be read before', async () => {
    await turnOn(true, new CommandOutcomeUnknownError(), true)
    await waitFor(() => expect(reads(subject)).toBe(2))
    // Not read yet: the switch stays where it was, it does not vanish.
    await act(async () => undefined)
    expect(shown.current?.value).toBe(false)
    connection('connecting')
    reachable = true
    connection('connected')
    await waitFor(() => expect(shown.current?.value).toBe(true))
    expect(reads(subject)).toBe(3)
  })

  it.each([
    ['was never sent', new HubNotConnectedError()],
    ['was refused', new Error('only an administrator may do this')],
  ])('goes back without another read when the command %s', async (_what, error) => {
    await turnOn(false, error, false)
    await waitFor(() => expect(shown.current?.value).toBe(false))
    expect(reads(subject)).toBe(1)
  })
})

describe('autotrack on a camera without it', () => {
  afterEach(cleanup)

  it('is an answer of "none", asked once, not a failed read', async () => {
    const seen: { current: unknown } = { current: undefined }
    function Probe(): null {
      const autotrack = usePtzAutotrack(101, true)
      const cached = useQueryClient().getQueryState(ptzAutotrackKey(101))
      React.useEffect(() => {
        seen.current = { value: autotrack.value, status: cached?.status, data: cached?.data }
      })
      return null
    }
    mountScreen(React.createElement(Probe), { hub: {} })
    await waitFor(() => expect(seen.current).toEqual({ value: null, status: 'success', data: null }))
    expect(hubCalls().filter((call) => call.path === 'ptzAutotrack.getStatus')).toHaveLength(1)
  })
})
