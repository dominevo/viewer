/**
 * @vitest-environment jsdom
 *
 * A pick shows at once but is kept only once the native write answered; a failed write puts the stored choice back.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const kit = vi.hoisted(() => ({
  readLockCalendarSelection: vi.fn<() => Promise<string | null>>(),
  writeLockCalendarSelection: vi.fn<(json: string) => Promise<void>>(),
}))
vi.mock('dominevo-push-kit', () => kit)
vi.mock('../../../connection/ConnectionProvider.js', () => ({ useConnection: () => ({ state: 'disconnected' }) }))

import { serializeSelection } from '../lock-calendar-model.js'
import { useLockCalendarChoice } from '../use-lock-calendars.js'

const STORED = { hubIds: ['work'], phoneIds: [], lines: 'compact' as const }
const NEXT = { hubIds: ['work', 'home'], phoneIds: [], lines: 'compact' as const }

describe('useLockCalendarChoice', () => {
  beforeEach(() => {
    kit.readLockCalendarSelection.mockReset().mockResolvedValue(serializeSelection(STORED))
    kit.writeLockCalendarSelection.mockReset()
  })

  it('keeps a pick the native side accepted', async () => {
    kit.writeLockCalendarSelection.mockResolvedValue(undefined)
    const { result } = renderHook(() => useLockCalendarChoice())
    await waitFor(() => expect(result.current.ready).toBe(true))
    act(() => result.current.update(NEXT))
    await waitFor(() => expect(kit.writeLockCalendarSelection).toHaveBeenCalledWith(serializeSelection(NEXT)))
    expect(result.current.selection).toEqual(NEXT)
    expect(result.current.writeFailed).toBe(false)
  })

  it('puts the stored choice back and says so when the write fails', async () => {
    kit.writeLockCalendarSelection.mockRejectedValue(new Error('no app group'))
    const { result } = renderHook(() => useLockCalendarChoice())
    await waitFor(() => expect(result.current.ready).toBe(true))
    act(() => result.current.update(NEXT))
    await waitFor(() => expect(result.current.writeFailed).toBe(true))
    expect(result.current.selection).toEqual(STORED)
  })
})
