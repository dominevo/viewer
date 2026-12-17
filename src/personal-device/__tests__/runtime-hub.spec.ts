import { beforeEach, describe, expect, it, vi } from 'vitest'

const warn = vi.fn()
import type { ReportOutcome } from '../reporter.js'

const runReportSpy = vi.fn(async (..._a: unknown[]): Promise<ReportOutcome> => ({ kind: 'sent' }))
let boundClient: Record<string, unknown> | null = {}
let boundServer: string | null = 'hub-b'

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: (...a: unknown[]) => warn(...a), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubClient: () => boundClient,
  getBoundHubServerId: () => boundServer,
}))
vi.mock('../reporter.js', () => ({ runReport: async (...a: unknown[]) => runReportSpy(...a) }))
vi.mock('../settings-store.js', () => ({
  usePersonalDeviceStore: { getState: () => ({ serverId: 'hub-a', settings: {} }) },
  loadPersonalDeviceSettings: async () => ({}),
  patchPersonalDeviceSettings: async () => ({}),
  readActiveHubPointer: async () => 'hub-a',
}))
vi.mock('../../store/server-scope.js', () => ({ useServerScopeStore: { getState: () => ({ serverId: null }) } }))

const { boundHubMatches, handleBackgroundFix } = await import('../runtime.js')

beforeEach(() => {
  warn.mockClear()
  runReportSpy.mockClear()
  boundClient = {}
  boundServer = 'hub-b'
})

describe('a report goes only to the hub its settings belong to', () => {
  it('matches only equal known ids', () => {
    expect(boundHubMatches('a', 'a')).toBe(true)
    expect(boundHubMatches('a', 'b')).toBe(false)
    expect(boundHubMatches(null, 'a')).toBe(false)
    expect(boundHubMatches('a', null)).toBe(false)
  })

  it('a background fix is refused when another hub is connected, and the log carries no coordinates', async () => {
    // bindHubForWake() === false: not settled, the queued fixes stay
    expect(await handleBackgroundFix({ latitude: 45.123456, longitude: 7.654321, timestamp: 1 })).toBe(false)
    expect(runReportSpy).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/45\.123|7\.654/)
  })

  it('goes on when the connected hub is the settings hub', async () => {
    boundServer = 'hub-a'
    expect(await handleBackgroundFix({ latitude: 45.123456, longitude: 7.654321, timestamp: 1 })).toBe(true)
    expect(warn).not.toHaveBeenCalled()
  })

  const outcomes: ReadonlyArray<readonly [string, ReportOutcome, boolean]> = [
    ['sent', { kind: 'sent' }, true],
    ['gated (spacing)', { kind: 'gated', reason: 'spacing' }, true],
    ['refused', { kind: 'refused', reason: 'x' }, true],
    ['empty', { kind: 'empty' }, true],
    ['failed', { kind: 'failed', reason: 'offline' }, false],
    ['no-hub', { kind: 'no-hub' }, false],
  ]
  it.each(outcomes)('a %s report settles the fix: %s -> %s (planning#1317)', async (_name, outcome, settled) => {
    boundServer = 'hub-a'
    runReportSpy.mockResolvedValueOnce(outcome)
    expect(await handleBackgroundFix({ latitude: 45, longitude: 7, timestamp: 1 })).toBe(settled)
  })
})
