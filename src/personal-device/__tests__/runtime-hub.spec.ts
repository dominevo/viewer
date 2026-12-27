import { beforeEach, describe, expect, it, vi } from 'vitest'

const warn = vi.fn()
import type { ReportOutcome } from '../reporter.js'

const SENT: ReportOutcome = { kind: 'sent', left: 0, carried: 1, longestWaitMs: 0 }
const runReportSpy = vi.fn(async (..._a: unknown[]): Promise<ReportOutcome> => SENT)
const added = vi.hoisted(() => vi.fn(async (_fixes: readonly unknown[]) => ({ fixes: [] })))
let boundClient: Record<string, unknown> | null = {}
let boundServer: string | null = 'hub-b'

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: (...a: unknown[]) => warn(...a), error: vi.fn() } }))
vi.mock('../../notifications/registration/runtime.js', () => ({
  getBoundHubClient: () => boundClient,
  getBoundHubServerId: () => boundServer,
}))
vi.mock('../reporter.js', () => ({ runReport: async (...a: unknown[]) => runReportSpy(...a) }))
const settings = { enabled: true, location: true, deviceId: 7, pausedUntil: null, lastAttemptAt: null, lastAcceptedAt: null }
vi.mock('../settings-store.js', () => ({
  usePersonalDeviceStore: { getState: () => ({ serverId: 'hub-a', settings, loaded: true }) },
  loadPersonalDeviceSettings: async () => settings,
  loadedSettingsOf: () => settings,
  settingsEpoch: () => 0,
  patchPersonalDeviceSettings: async () => ({}),
  readActiveHubPointer: async () => 'hub-a',
}))
vi.mock('../location-permission.js', () => ({ readLocationSnapshot: async () => ({ granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }) }))
vi.mock('../trail-store.js', () => ({ trailFor: () => ({ read: async () => ({ fixes: [] }), add: added }), forgetTrail: async () => undefined }))
vi.mock('../delivery-log.js', () => ({ countFixes: async () => undefined, countDropped: async () => undefined, countCrossing: async () => undefined, countReport: async () => undefined }))
vi.mock('../../device-cert/runtime.js', () => ({ defaultDeviceName: () => 'phone' }))
vi.mock('../../store/server-scope.js', () => ({ useServerScopeStore: { getState: () => ({ serverId: null }) } }))

const { boundHubMatches, handleBackgroundFix, keepFixes } = await import('../runtime.js')

beforeEach(() => {
  warn.mockClear()
  runReportSpy.mockClear()
  added.mockClear()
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

  it('another hub is connected: the fix is kept for its own hub, not sent, and the log carries no coordinates', async () => {
    await handleBackgroundFix({ latitude: 10.123456, longitude: 20.654321, timestamp: 1 })
    expect(added).toHaveBeenCalledTimes(1)
    expect(runReportSpy).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/10\.123|20\.654/)
  })

  it('goes on when the connected hub is the settings hub', async () => {
    boundServer = 'hub-a'
    await handleBackgroundFix({ latitude: 10, longitude: 20, timestamp: 1 })
    expect(runReportSpy).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
  })

  it('a fix that could not be written is not settled: the native queue keeps it (planning#1317)', async () => {
    expect(await keepFixes([{ latitude: 10, longitude: 20, timestamp: 1 }])).toBe(true)
    added.mockRejectedValueOnce(new Error('disk full'))
    expect(await keepFixes([{ latitude: 10, longitude: 20, timestamp: 1 }])).toBe(false)
  })
})
