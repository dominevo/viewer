import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../connection/ConnectionProvider.js', () => ({ useConnection: vi.fn() }))

import { invalidateFootageReads } from '../use-storage-management.js'

describe('invalidateFootageReads (planning#1337)', () => {
  it('marks the timeline activity read stale, not only the recording reads', async () => {
    const client = new QueryClient()
    // A past window: the activity query never goes stale on its own.
    const activityKey = ['v2', 'analytics', 'activity', 'cam-1', 'plan', 1, 2]
    const availabilityKey = ['v2', 'recording', 'availability', 'cam-1', 'plan', 1, 2]
    client.setQueryData(activityKey, { recording: [{ startMs: 1, endMs: 2 }] })
    client.setQueryData(availabilityKey, { ranges: [] })

    invalidateFootageReads(client)

    expect(client.getQueryState(activityKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(availabilityKey)?.isInvalidated).toBe(true)
  })
})
