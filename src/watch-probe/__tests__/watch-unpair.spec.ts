import { beforeEach, describe, expect, it, vi } from 'vitest'

const sendWatchUnpair = vi.fn<(hubKey: string) => Promise<boolean>>()
vi.mock('dominevo-push-kit', () => ({ sendWatchUnpair }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))

import { unpairWatchHub } from '../watch-unpair.js'

describe('unpairWatchHub', () => {
  beforeEach(() => {
    sendWatchUnpair.mockReset()
  })

  it('queues the removal under the phone id of the hub', async () => {
    sendWatchUnpair.mockResolvedValue(true)
    await unpairWatchHub('hub-b')
    expect(sendWatchUnpair).toHaveBeenCalledWith('hub-b')
  })

  it('never fails the removal that triggered it', async () => {
    sendWatchUnpair.mockImplementation(async () => {
      throw new Error('no module')
    })
    await expect(unpairWatchHub('hub-b')).resolves.toBeUndefined()
  })
})
