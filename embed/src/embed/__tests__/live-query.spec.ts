import { afterEach, describe, expect, it, vi } from 'vitest'
import type { System } from '@dominevo/sdk'
import { liveQueryOf } from '../live-query'

const emitted: unknown[] = []
vi.mock('../host-bridge', () => ({ emitHost: (m: unknown) => emitted.push(m) }))
afterEach(() => { emitted.length = 0 })

const systemWith = (trpcClient: object): System => Object.assign(Object.create(null), { trpcClient })

describe('the live read', () => {
  it('finds a procedure by router and method name and passes the input', async () => {
    const query = vi.fn(async (i: unknown) => ({ got: i }))
    const read = liveQueryOf(systemWith({ deviceManager: { getBindings: { query } } }))
    expect(await read('deviceManager', 'getBindings', { deviceId: 7 })).toEqual({ got: { deviceId: 7 } })
  })

  it('answers null for a procedure that does not exist', async () => {
    expect(await liveQueryOf(systemWith({}))('x', 'y', { deviceId: 1 })).toBeNull()
  })

  it('a hub that lacks the procedure is reported once per system, not per read', async () => {
    const read = liveQueryOf(systemWith({}))
    await read('x', 'y', { deviceId: 1 })
    await read('x', 'y', { deviceId: 1 })
    await read('x', 'y', { deviceId: 2 })
    expect(emitted).toHaveLength(1)
    expect(emitted[0]).toEqual(expect.objectContaining({ data: expect.objectContaining({ deviceId: 1 }) }))
  })

  it('a failed read answers null AND logs it with the device', async () => {
    const query = vi.fn(async () => { throw new Error('boom') })
    const read = liveQueryOf(systemWith({ r: { m: { query } } }))
    expect(await read('r', 'm', { deviceId: 9 })).toBeNull()
    expect(emitted).toEqual([
      expect.objectContaining({ type: 'log', data: expect.objectContaining({ deviceId: 9, error: 'boom' }) }),
    ])
  })
})
