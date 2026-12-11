import { describe, expect, it, vi } from 'vitest'
import type { RawReadings } from '../build-report.js'
import type { PersonalDeviceHubApi } from '../hub-calls.js'
import { runReport, type ReporterDeps } from '../reporter.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const NOW = 1_800_000_000_000
const ready: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 9 }
const readings: RawReadings = {
  takenAt: NOW,
  location: { latitude: 45, longitude: 7, timestamp: NOW - 1000 },
  batteryLevel: 0.5,
  charging: false,
  linkType: 'cellular',
  appState: 'background',
}

function setup(settings = ready, answer: Awaited<ReturnType<PersonalDeviceHubApi['report']>> = { ok: true, value: { accepted: true } }) {
  let current = settings
  const report = vi.fn(async () => answer)
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
  const deps: ReporterDeps = {
    now: () => NOW,
    settings: () => current,
    patch: async (p) => {
      current = { ...current, ...p }
    },
    installationId: async () => 'inst',
    collect: async () => readings,
    hub: async (): Promise<PersonalDeviceHubApi> => ({
      listMine: async () => ({ ok: true, value: [] }),
      adopt: async (id) => ({ ok: true, value: id }),
      unregister: async () => ({ ok: true, value: true }),
      places: async () => ({ ok: true, value: [] }),
      report,
    }),
    log,
  }
  return { deps, report, log, state: () => current }
}

describe('runReport', () => {
  it('sends one report and records the attempt and the acceptance', async () => {
    const t = setup()
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'sent' })
    expect(t.report).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 9, installationId: 'inst', at: NOW }))
    expect(t.state()).toMatchObject({ lastAttemptAt: NOW, lastAcceptedAt: NOW })
  })

  it('sends nothing while paused, and says why in the log', async () => {
    const t = setup({ ...ready, pausedUntil: NOW + 1000 })
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'gated', reason: 'paused' })
    expect(t.report).not.toHaveBeenCalled()
    expect(t.log.debug).toHaveBeenCalled()
  })

  it('logs a hub refusal (too-soon) at warn and does not mark it accepted', async () => {
    const t = setup(ready, { ok: true, value: { accepted: false, reason: 'too-soon' } })
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'refused', reason: 'too-soon' })
    expect(t.log.warn).toHaveBeenCalledWith('report refused by the hub', expect.objectContaining({ reason: 'too-soon' }))
    expect(t.state().lastAcceptedAt).toBeNull()
  })

  it('logs a failed call at warn', async () => {
    const t = setup(ready, { ok: false, reason: 'unreachable', message: 'down' })
    expect(await runReport(t.deps, 'foreground')).toEqual({ kind: 'failed', reason: 'unreachable' })
    expect(t.log.warn).toHaveBeenCalled()
  })

  it('does not send an empty report', async () => {
    const t = setup({ ...ready, location: false, battery: false, network: false, appState: false })
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'empty' })
    expect(t.report).not.toHaveBeenCalled()
    expect(t.log.info).toHaveBeenCalled()
  })

  it('with no hub connection it logs instead of dropping silently', async () => {
    const t = setup()
    const deps: ReporterDeps = { ...t.deps, hub: async () => null }
    expect(await runReport(deps, 'background-task')).toEqual({ kind: 'no-hub' })
    expect(t.log.info).toHaveBeenCalled()
  })
})
