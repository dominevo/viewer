import { describe, expect, it, vi } from 'vitest'
import type { RawReadings } from '../build-report.js'
import { createEnvelopeRecord } from '../envelope-proof.js'
import type { PersonalDeviceHubApi, ReportInput, ReportResult } from '../hub-calls.js'
import { runReport, type ReporterDeps } from '../reporter.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'
import { addFixes, batchAccepted, batchRefused, EMPTY_TRAIL, trailOf, type Trail } from '../trail.js'

const NOW = 1_800_000_000_000
const ready: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 9 }
const readings: RawReadings = {
  takenAt: NOW,
  location: { latitude: 10, longitude: 20, timestamp: NOW - 1000 },
  batteryLevel: 0.5,
  charging: false,
  linkType: 'cellular',
  appState: 'background',
}

function setup(settings = ready, answer: ReportResult = { ok: true, value: { accepted: true } }) {
  let current = settings
  let trail: Trail = trailOf(EMPTY_TRAIL, 9)
  const change = async (next: Trail): Promise<Trail> => (trail = next)
  const report = vi.fn(async (_input: ReportInput) => answer)
  const collect = vi.fn(async (_s: PersonalDeviceSettings, _t: number, wantPosition: boolean) => (wantPosition ? readings : { ...readings, location: null }))
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
  const deps: ReporterDeps = {
    now: () => NOW,
    settings: () => current,
    patch: async (p) => {
      current = { ...current, ...p }
    },
    installationId: async () => 'inst',
    collect,
    position: async (s) => ({ sends: s.location, access: null }),
    trail: () => ({
      read: async () => trail,
      add: (fixes) => change(addFixes(trail, fixes)),
      accepted: (batch) => change(batchAccepted(trail, batch)),
      refused: (batch) => change(batchRefused(trail, batch)),
    }),
    register: async () => null,
    envelope: createEnvelopeRecord(),
    hub: async (): Promise<PersonalDeviceHubApi> => ({
      listMine: async () => ({ ok: true, value: [] }),
      adopt: async (id) => ({ ok: true, value: id }),
      unregister: async () => ({ ok: true, value: true }),
      places: async () => ({ ok: true, value: [] }),
      report,
    }),
    log,
  }
  return { deps, report, collect, log, state: () => current, trail: () => trail.fixes.map((f) => f.fixAt), seed: (times: readonly number[]) => change(addFixes(trail, times.map((fixAt) => ({ latitude: 10, longitude: 20, fixAt })))) }
}

describe('runReport', () => {
  it('sends one report and records the attempt and the acceptance', async () => {
    const t = setup()
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'sent', left: 0, carried: 1, longestWaitMs: 1000 })
    expect(t.report).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 9, installationId: 'inst', at: NOW }))
    expect(t.state()).toMatchObject({ lastAttemptAt: NOW, lastAcceptedAt: NOW })
  })

  it('sends nothing while paused, and says why in the log', async () => {
    const t = setup({ ...ready, pausedUntil: NOW + 1000 })
    expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'gated', reason: 'paused' })
    expect(t.report).not.toHaveBeenCalled()
    expect(t.log.debug).toHaveBeenCalled()
  })

  it('keeps the positions after any refusal; "too-soon" is ordinary, another reason is a warning', async () => {
    for (const [reason, level] of [['too-soon', 'info'], ['trail-not-recorded', 'warn']] as const) {
      const t = setup(ready, { ok: true, value: { accepted: false, reason } })
      expect(await runReport(t.deps, 'location-update')).toEqual({ kind: 'refused', reason })
      expect(t.log[level]).toHaveBeenCalledWith('report refused by the hub', expect.objectContaining({ reason }))
      expect(t.state().lastAcceptedAt).toBeNull()
      expect(t.trail()).toEqual([NOW - 1000])
    }
  })

  it('no connection is not a warning each time; another failure is', async () => {
    const away = setup(ready, { ok: false, reason: 'unreachable', message: 'down' })
    expect(await runReport(away.deps, 'foreground')).toEqual({ kind: 'failed', reason: 'unreachable', retry: true })
    expect(away.log.warn).not.toHaveBeenCalled()
    expect(away.log.info).toHaveBeenCalled()
    const refused = setup(ready, { ok: false, reason: 'unauthorized', message: 'no' })
    expect(await runReport(refused.deps, 'foreground')).toEqual({ kind: 'failed', reason: 'unauthorized', retry: false })
    expect(refused.log.warn).toHaveBeenCalled()
    expect(refused.trail()).toEqual([NOW - 1000])
  })

  it('a fresh position goes after the trail, never alone before it', async () => {
    const t = setup()
    await t.seed([NOW - 3_000_000, NOW - 2_000_000])
    await runReport(t.deps, 'foreground')
    expect(t.report.mock.calls[0]?.[0].locations?.map((f) => f.fixAt)).toEqual([NOW - 3_000_000, NOW - 2_000_000, NOW - 1000])
  })

  it('reads the position again only when the newest fix on disk does not say where the phone is now', async () => {
    const t = setup()
    await t.seed([NOW - 5000])
    await runReport(t.deps, 'location-update')
    expect(t.collect.mock.calls[0]?.[2]).toBe(false)
    const old = setup()
    await old.seed([NOW - 60 * 60_000])
    await runReport(old.deps, 'location-update')
    expect(old.collect.mock.calls[0]?.[2]).toBe(true)
  })

  it('a crossed place takes only a point of the last two minutes for where the phone is now', async () => {
    for (const [ageMs, readAgain] of [[2 * 60_000, false], [2 * 60_000 + 1, true]] as const) {
      const t = setup()
      await t.seed([NOW - ageMs])
      await runReport(t.deps, 'region')
      expect(t.collect.mock.calls[0]?.[2]).toBe(readAgain)
    }
  })

  it('stops when another hub was opened while it waited for the connection', async () => {
    const t = setup()
    let calls = 0
    const deps: ReporterDeps = { ...t.deps, settings: () => ((calls += 1) === 1 ? ready : null) }
    expect(await runReport(deps, 'foreground')).toEqual({ kind: 'gated', reason: 'hub-changed' })
    expect(t.report).not.toHaveBeenCalled()
  })

  it('a position that may not go: no reading of it, no trail, no Wi-Fi name; the trail stays on disk', async () => {
    const t = setup()
    t.collect.mockResolvedValue({ ...readings, location: null, linkType: 'wifi', ssid: 'home-net' })
    await t.seed([NOW - 5000])
    const deps: ReporterDeps = { ...t.deps, position: async () => ({ sends: false, access: { background: false, permission: 'when-in-use' } }) }
    expect(await runReport(deps, 'background-task')).toEqual({ kind: 'sent', left: 0, carried: 0, longestWaitMs: 0 })
    expect(t.collect.mock.calls[0]?.[0].location).toBe(false)
    expect(t.collect.mock.calls[0]?.[2]).toBe(false)
    const report = t.report.mock.calls[0]?.[0]
    expect(report).toMatchObject({ network: { type: 'wifi' }, positionAccess: { background: false, permission: 'when-in-use' } })
    expect(report).not.toHaveProperty('locations')
    expect(report?.network).not.toHaveProperty('ssid')
    expect(t.trail()).toEqual([NOW - 5000])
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
