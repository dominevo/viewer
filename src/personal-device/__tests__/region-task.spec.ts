/**
 * The geofence task callback: an enter/exit reaches `handleRegionEvent`, an error or an unknown event does not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Executor = (body: { data?: unknown; error: { message: string } | null }) => Promise<void>
const captured = vi.hoisted(() => ({ executors: new Map<string, Executor>(), handle: vi.fn(async (..._a: unknown[]) => undefined) }))

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../runtime.js', () => ({ handleRegionEvent: (...a: unknown[]) => captured.handle(...a), handleBackgroundFix: vi.fn() }))
vi.mock('../native.js', () => ({
  loadTaskManager: () => ({ defineTask: (name: string, run: Executor) => captured.executors.set(name, run) }),
  loadLocationNext: () => null,
  loadSignificantLocation: () => null,
}))

beforeEach(() => {
  captured.handle.mockClear()
})

async function regionTask(): Promise<Executor> {
  vi.resetModules()
  captured.executors.clear()
  const { PERSONAL_DEVICE_REGION_TASK } = await import('../task.js')
  const run = captured.executors.get(PERSONAL_DEVICE_REGION_TASK)
  if (run === undefined) throw new Error('the region task was not defined')
  return run
}

describe('region task', () => {
  it('maps the OS event types to enter and exit and passes the place id', async () => {
    const run = await regionTask()
    await run({ data: { eventType: 1, region: { identifier: 'p1' } }, error: null })
    await run({ data: { eventType: 2, region: { identifier: 'p2' } }, error: null })
    expect(captured.handle.mock.calls.map((call) => call.slice(0, 2))).toEqual([['enter', 'p1'], ['exit', 'p2']])
  })
  it('ignores an error body and an unknown event', async () => {
    const run = await regionTask()
    await run({ error: { message: 'denied' } })
    await run({ data: { eventType: 9 }, error: null })
    expect(captured.handle).not.toHaveBeenCalled()
  })
})
