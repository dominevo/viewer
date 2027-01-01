/**
 * @vitest-environment jsdom
 *
 * Settings → Versions on a phone (planning#909): the installed binary, the Shell, and each app by the copy that runs.
 * And the two neighbours that moved with it: the ready live view switch, the loading measures.
 */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../../testing/mount.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { VIEWER_WEB_MOUNT, parseAppInfos, type AppCatalog } from '../../../apps/app-catalog.js'
import { AppInfoSheetView } from '../../../apps/AppInfoSheet.js'
import { appVersionRows } from '../../../apps/app-versions.js'
import type { HeldBuild } from '../../../plugins/held-builds.js'
import type { PhoneBuild } from '../../../plugins/use-phone-builds.js'
import { useAppBuildsStore, type AppBuildPhase } from '../../../plugins/app-builds-store.js'
import { useAppLoadMeasures } from '../../../plugins/app-load-measures.js'
import { DEVICE_SETTINGS_DEFAULTS, useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { DiagnosticsSection } from '../AdvancedSegment.js'
import { ViewingSegment } from '../ViewingSegment.js'
import { NativeVersionsSection } from '../VersionsSection.js'
import { phoneAppRowModel, type PhoneAppRowInput } from '../version-list-model.js'

const reload = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../../../lib/reload-runtime.js', () => ({ reloadRuntimeForUpdate: reload }))
vi.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'ExpoApplication' ? { nativeApplicationVersion: '1.0.2', nativeBuildVersion: '16' } : null),
}))
vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'h', serverUrl: 'http://hub.test:8080' } as never }) }
})
const phone = vi.hoisted(() => ({ held: {} as Record<string, Pick<HeldBuild, 'running' | 'next' | 'runningBeta'>> }))
vi.mock('../../../plugins/phone-builds.js', () => ({ phoneBuilds: () => ({ rehome: async () => undefined, inspect: async (family: string) => { const { running, next, runningBeta } = phone.held[family] ?? { running: null, next: null }; return { running, next, ...(runningBeta === true ? { runningBeta } : {}), runningVersion: running, nextVersion: next } } }) }))

const entryOf = (id: string, entry: Record<string, unknown>): unknown => ({ addonId: `addon-${id}`, app: { id, label: { key: `none.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } })
const plugin = (id: string, version: string): unknown => entryOf(id, { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 1, version })
const apps = parseAppInfos([
  entryOf('viewer', { kind: 'web', path: VIEWER_WEB_MOUNT, auth: 'session-cookie' }),
  plugin('Calendar', '0.2.4+b'),
  plugin('Media', '1.1.0+a'),
]) ?? []

const row = (id: string): HTMLElement => screen.getByTestId(`about-app-${id}`)
const mount = (catalog: AppCatalog = { status: 'answered', apps }): void => void mountScreen(React.createElement(NativeVersionsSection, { catalog, onOpenApp: vi.fn() }), { hub: {} })

beforeEach(() => {
  phone.held = { 'h|addon-Calendar|app:Calendar': { running: '0.2.3+a', next: '0.2.4+b' }, 'h|addon-Media|app:Media': { running: '1.1.0+a', next: null } }
  useAppBuildsStore.getState().reset()
  useDeviceSettingsStore.setState({ settings: DEVICE_SETTINGS_DEFAULTS, hydrated: true })
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  reload.mockClear()
})

describe('the rows', () => {
  it('App installed is the version and build of the binary, the Shell the version of the JS', () => {
    mount()
    expect(within(row('app-shell')).getByText('App installed')).toBeTruthy()
    expect(within(row('app-shell')).getByText('1.0.2 (16)')).toBeTruthy()
    expect(within(row('viewer-bundle')).getByText('Shell')).toBeTruthy()
    expect(within(row('viewer-bundle')).getByText('0.0.0-test')).toBeTruthy()
  })
  it('each app shows the copy that runs and what waits; Cameras is included in the app', async () => {
    mount()
    await waitFor(() => expect(within(row('Calendar')).getByText('0.2.3 → 0.2.4')).toBeTruthy())
    expect(within(row('Media')).getByText('1.1.0')).toBeTruthy()
    expect(within(row('Media')).getByText('Up to date')).toBeTruthy()
    expect(within(row('viewer')).getByText('Included in the app')).toBeTruthy()
    fireEvent.click(screen.getByTestId('version-menu-Calendar'))
    fireEvent.click(screen.getByTestId('version-action-restart'))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })
  it('each app names its track: that of the copy that runs, not of the one the hub lists', async () => {
    const catalog = (track: 'beta' | 'stable'): AppCatalog => ({ status: 'answered', apps: apps.map((info) => (info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: { ...info.app.entry, track } } } : info)) })
    // Calendar still runs a beta, Media runs what the hub lists as stable now: it was promoted.
    phone.held = { 'h|addon-Calendar|app:Calendar': { running: '0.2.3+a', next: null, runningBeta: true }, 'h|addon-Media|app:Media': { running: '1.1.0+a', next: null, runningBeta: true } }
    mount(catalog('stable'))
    await waitFor(() => expect(within(row('Calendar')).getByText('Beta · Hosted app')).toBeTruthy())
    expect(within(row('Media')).getByText('Stable · Hosted app')).toBeTruthy()
    cleanup()
    // Nothing on the phone yet: the track of what will come.
    phone.held = { 'h|addon-Media|app:Media': { running: '1.0.0+a', next: null } }
    mount(catalog('beta'))
    await waitFor(() => expect(within(row('Calendar')).getByText('Beta · Hosted app')).toBeTruthy())
    expect(within(row('Media')).getByText('Stable · Hosted app')).toBeTruthy()
  })
  it('a withdrawn build is not named as the one to come', async () => {
    phone.held = { 'h|addon-Media|app:Media': { running: '1.0.0+a', next: null } }
    mount({ status: 'answered', apps: apps.map((info) => (info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: { ...info.app.entry, withdrawn: true as const } } } : info)) })
    await waitFor(() => expect(within(row('Media')).getByText(/1\.0\.0/)).toBeTruthy())
    expect(within(row('Media')).queryByText(/1\.1\.0/)).toBeNull()
  })
  it('the saved list claims no app is up to date', async () => {
    mount({ status: 'answered', apps, saved: 'pending' })
    await waitFor(() => expect(within(row('Media')).getByText('1.1.0')).toBeTruthy())
    expect(within(row('Media')).queryByText('Up to date')).toBeNull()
  })
})

describe('phoneAppRowModel', () => {
  const copy = (running: string | null, phase: AppBuildPhase, listed = false): PhoneBuild => ({ running, runningVersion: running, next: null, nextVersion: null, phase, listed, track: 'stable' })
  const of = (over: Partial<PhoneAppRowInput>) => phoneAppRowModel({ id: 'a', label: 'A', sub: '', onOpen: () => undefined, phone: copy('1.0.0+aaaaaaaaaa', 'idle', over.listed === undefined), listed: '1.0.0+aaaaaaaaaa', needsAppUpdate: false, notDownloaded: 'none', ...over })
  it('a phone whose only copy does not open says so, whatever the hub lists', () => {
    const phone: PhoneBuild = { ...copy('1.0.0+a', 'idle', true), broken: true }
    expect(of({ phone }).state.kind).toBe('failed')
    expect(of({ phone, listed: null }).state.kind).toBe('failed')
  })
  it('says where each app stands', () => {
    expect(of({}).state.kind).toBe('upToDate')
    expect(of({ listed: '1.1.0+b' })).toMatchObject({ state: { kind: 'available' }, installed: '1.0.0', available: '1.1.0' })
    expect(of({ listed: '1.1.0+b', needsAppUpdate: true }).state.kind).toBe('needsAppUpdate')
    expect(of({ listed: '1.1.0+b', phone: copy('1.0.0+a', 'downloading') }).state).toEqual({ kind: 'downloading', progress: null })
    expect(of({ listed: '1.1.0+b', phone: copy('1.0.0+a', 'failed') }).state.kind).toBe('failed')
    expect(of({ phone: copy(null, 'idle') })).toMatchObject({ installed: 'none', state: { kind: 'none' } })
    expect(of({ phone: null })).toMatchObject({ installed: '—', state: { kind: 'none' } })
  })
  it('the newest copy this app can run does not hide that a newer one needs an app update', () => {
    expect(of({ phone: copy('1.0.0+a', 'idle', true), listed: '1.1.0+b', needsAppUpdate: true })).toMatchObject({ state: { kind: 'needsAppUpdate' }, installed: '1.0.0', available: '1.1.0' })
  })
  it('tells two builds of one version apart', () => {
    expect(of({ listed: '1.0.0+bbbbbbbbbb' })).toMatchObject({ installed: '1.0.0 (aaaaaaa)', available: '1.0.0 (bbbbbbb)' })
  })
})

describe('About this app', () => {
  it('shows the build that runs, and does not lend it the host API of another build', () => {
    const info = apps.find((a) => a.app.id === 'Calendar')
    if (info === undefined) throw new Error('no app')
    const rows = appVersionRows({ info, shellVersion: null, hostApi: 1, loadedFrom: 'cache', running: { version: '0.2.3+a', listed: false } })
    expect(rows.slice(0, 3)).toEqual([{ id: 'version', value: '0.2.3' }, { id: 'build', value: 'a' }, { id: 'builtFor', value: '—' }])
  })
})

describe('a newer build this app cannot run', () => {
  const info = apps.find((a) => a.app.id === 'Calendar')
  const sheet = (followed: boolean, running: { version: string; listed: boolean } | null): void => {
    if (info?.app.entry.kind !== 'rn-plugin') throw new Error('no app')
    const entry = { ...info.app.entry, needsApp: { version: '0.3.0', hostApi: 99, missing: [], followed } }
    mountScreen(React.createElement(AppInfoSheetView, { info: { ...info, app: { ...info.app, entry } }, shellVersion: null, loadedFrom: null, running, onClose: vi.fn() }), { hub: {} })
  }
  it('is one line in About this app while the app opens, and the refusal when nothing does', () => {
    sheet(false, null)
    expect(screen.getByText('A newer Calendar needs an app update.')).toBeTruthy()
    cleanup()
    sheet(true, { version: '0.2.3', listed: false })
    expect(screen.getByText('A newer Calendar needs an app update.')).toBeTruthy()
    cleanup()
    sheet(true, null)
    expect(screen.getByText('Calendar needs a newer version of this app than the one installed.')).toBeTruthy()
  })
})

describe('the ready live view switch', () => {
  const LABEL = 'Keep the live view ready (trial)'
  it('is in the Cameras settings, writes the same device value, and left Diagnostics', () => {
    mountScreen(React.createElement(DiagnosticsSection), { hub: {} })
    expect(screen.queryByText(LABEL)).toBeNull()
    cleanup()
    mountScreen(React.createElement(ViewingSegment), { hub: {} })
    expect(screen.getByText(LABEL)).toBeTruthy()
    fireEvent.click(within(screen.getByText(LABEL).parentElement!.parentElement!).getByRole('switch'))
    expect(useDeviceSettingsStore.getState().settings.readyLiveView).toBe(true)
  })
  it('is not offered in a browser', () => {
    setTestPlatform('web')
    mountScreen(React.createElement(ViewingSegment), { hub: {} })
    expect(screen.queryByText(LABEL)).toBeNull()
  })
})

describe('the live protocol choice', () => {
  afterEach(() => useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } })))
  it.each(['ios', 'web'] as const)('is one row of the Cameras settings on %s, on WebRTC until the other is chosen', async (platform) => {
    setTestPlatform(platform)
    mountScreen(React.createElement(ViewingSegment), { hub: {} })
    const row = screen.getByText('Live protocol')
    expect(within(row.parentElement!.parentElement!).getByText('WebRTC')).toBeTruthy()
    // What Dominevo does not have is said next to the choice.
    expect(screen.getByText(/reaches you, live or recorded\. An answered doorbell call follows this choice too/)).toBeTruthy()
    fireEvent.click(row)
    fireEvent.click(await screen.findByText('Dominevo'))
    expect(useDeviceSettingsStore.getState().settings.liveProtocol).toBe('hub')
  })
})

describe('App loading in Diagnostics', () => {
  it('shows the last values of each app, and nothing before one was opened', () => {
    useAppLoadMeasures.setState({ last: {} })
    mountScreen(React.createElement(DiagnosticsSection), { hub: {} })
    expect(screen.queryByTestId('app-loading')).toBeNull()
    cleanup()
    useAppLoadMeasures.setState({ last: { Media: { bytes: 2048, readMs: 3, evalMs: 40, firstRenderMs: 120, build: '1.1.0+a', version: '1.1.0+a', from: 'cache' } } })
    mountScreen(React.createElement(DiagnosticsSection), { hub: {} })
    expect(screen.getByText('Media 1.1.0')).toBeTruthy()
    expect(screen.getByText(/read 3 ms · evaluation 40 ms · first screen 120 ms/)).toBeTruthy()
  })
})
