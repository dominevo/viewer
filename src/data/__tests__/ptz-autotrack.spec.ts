/**
 * The PTZ panel's Autotrack switch model (planning#1370): nothing until the camera
 * answered, the answer's `enabled` once it did, and a real rollback when the write fails.
 */
import { describe, expect, it } from 'vitest'
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { QueryClient } from '@tanstack/react-query'

import {
  autotrackSwitchValue,
  parseAutotrackStatus,
  ptzAutotrackKey,
  setAutotrackOptimistic,
  type AutotrackStatus,
} from '../ptz-autotrack.js'

const status = (enabled: boolean): AutotrackStatus => ({ enabled })

describe('parseAutotrackStatus', () => {
  it('reads a boolean enabled and refuses everything else', () => {
    expect(parseAutotrackStatus({ enabled: false, lastChangedAt: 0 })).toEqual({ enabled: false })
    expect(parseAutotrackStatus({ enabled: 'yes' })).toBeNull()
    expect(parseAutotrackStatus(null)).toBeNull()
  })
})

describe('autotrackSwitchValue', () => {
  it('shows nothing while the query has not answered, and after a failed or absent read', () => {
    expect(autotrackSwitchValue(undefined)).toBeNull()
    expect(autotrackSwitchValue(null)).toBeNull()
  })

  it('reflects the answered enabled flag, off included', () => {
    expect(autotrackSwitchValue(status(true))).toBe(true)
    expect(autotrackSwitchValue(status(false))).toBe(false)
  })
})

describe('setAutotrackOptimistic', () => {
  const key = ptzAutotrackKey(7)

  it('moves the cache at once and keeps it when the write succeeds', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(key, status(false))
    let seenDuringWrite: boolean | null = null
    await setAutotrackOptimistic({
      queryClient,
      key,
      enabled: true,
      write: async () => {
        seenDuringWrite = autotrackSwitchValue(queryClient.getQueryData<AutotrackStatus>(key))
      },
    })
    expect(seenDuringWrite).toBe(true)
  })

  it('rolls back to the previous status and rethrows when the write fails', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(key, status(false))
    await expect(
      setAutotrackOptimistic({
        queryClient,
        key,
        enabled: true,
        write: () => Promise.reject(new Error('camera refused')),
      }),
    ).rejects.toThrow('camera refused')
    expect(autotrackSwitchValue(queryClient.getQueryData<AutotrackStatus>(key))).toBe(false)
  })

  it.each([
    ['is stale, so it is read again, when nobody knows whether the write ran', new CommandOutcomeUnknownError(), true],
    ['is kept when the write was never sent', new HubNotConnectedError(), false],
    ['is kept when the write was refused', new Error('camera refused'), false],
  ])('the previous status %s', async (_what, error, stale) => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(key, status(false))
    await expect(
      setAutotrackOptimistic({ queryClient, key, enabled: true, write: () => Promise.reject(error) }),
    ).rejects.toBe(error)
    expect(autotrackSwitchValue(queryClient.getQueryData<AutotrackStatus>(key))).toBe(false)
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(stale)
  })
})
