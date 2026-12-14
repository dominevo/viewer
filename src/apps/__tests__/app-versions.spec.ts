import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppInfo, type ShellAppEntry } from '../app-catalog.js'
import { appCompat, appShortVersion, appVersionRows, hubVersionOf, splitPluginVersion } from '../app-versions.js'

const info = (entry: ShellAppEntry, extra: Partial<AppInfo> = {}): AppInfo => ({
  addonId: 'addon-x',
  app: { id: 'x', label: { key: 'k', fallback: 'X' }, icon: { kind: 'glyph', name: 'layers' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
  ...extra,
})
const plugin = (hostApi: number, version = '0.1.51+abc123def456'): ShellAppEntry => ({ kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi, version })
const HOST = 6

describe('splitPluginVersion', () => {
  it('splits the version from the build hash', () => {
    expect(splitPluginVersion('0.1.51+abc123def456')).toEqual({ version: '0.1.51', build: 'abc123def456' })
  })
  it('a version without + has no build', () => {
    expect(splitPluginVersion('0.1.51')).toEqual({ version: '0.1.51', build: null })
    expect(splitPluginVersion('0.1.51+')).toEqual({ version: '0.1.51', build: null })
  })
})

describe('appCompat', () => {
  it('is ok at and below the host API, needs an update above it', () => {
    expect(appCompat(plugin(HOST), HOST)).toBe('ok')
    expect(appCompat(plugin(HOST - 1), HOST)).toBe('ok')
    expect(appCompat(plugin(HOST + 1), HOST)).toBe('needs-app-update')
  })
  it('only a plugin declares a host API', () => {
    expect(appCompat({ kind: 'web', path: '/a', auth: 'handoff' }, 0)).toBe('ok')
    expect(appCompat({ kind: 'addon-page', pageId: 'p' }, 0)).toBe('ok')
    expect(appCompat({ kind: 'native', route: '/media' }, 0)).toBe('ok')
  })
})

describe('appVersionRows', () => {
  const base = { shellVersion: '1.0.9', hostApi: HOST, loadedFrom: null } as const
  
  it('a plugin shows version, build, both host APIs, provider and where it loaded from', () => {
    const rows = appVersionRows({ ...base, info: info(plugin(5)), loadedFrom: 'cache' })
    expect(rows).toEqual([
      { id: 'version', value: '0.1.51' },
      { id: 'build', value: 'abc123def456' },
      { id: 'builtFor', value: '5' },
      { id: 'hostApi', value: '6' },
      { id: 'addonVersion', value: '—' },
      { id: 'providedBy', value: 'addon-x' },
      { id: 'loadedFrom', value: 'cache' },
    ])
  })
  it('a plugin not loaded yet reads — and a version without build reads — for the build', () => {
    const rows = appVersionRows({ ...base, info: info(plugin(6, '0.1.51')) })
    expect(rows.find((r) => r.id === 'build')?.value).toBe('—')
    expect(rows.find((r) => r.id === 'loadedFrom')?.value).toBe('—')
  })
  it('the addon version row is always there: the hub value, or — (unknown) from an older hub', () => {
    const value = (i: AppInfo): string | undefined => appVersionRows({ ...base, info: i }).find((r) => r.id === 'addonVersion')?.value
    expect(value(info(plugin(6)))).toBe('—')
    expect(value(info(plugin(6), { addonVersion: '2.0.1' }))).toBe('2.0.1')
  })
  it('the hosted Viewer shows the shell version, no plugin facts', () => {
    const viewer = info({ kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' })
    expect(appVersionRows({ ...base, info: viewer })).toEqual([
      { id: 'version', value: '1.0.9' },
      { id: 'providedBy', value: 'addon-x' },
    ])
    expect(appVersionRows({ ...base, shellVersion: null, info: viewer })[0]).toEqual({ id: 'version', value: '—' })
  })
  it('web, addon-page and native apps show the addon version, unknown when the hub omits it', () => {
    for (const entry of [{ kind: 'web', path: '/a', auth: 'handoff' }, { kind: 'addon-page', pageId: 'p' }, { kind: 'native', route: '/media' }] as const) {
      expect(appVersionRows({ ...base, info: info(entry) })[0]).toEqual({ id: 'version', value: '—' })
      expect(appVersionRows({ ...base, info: info(entry, { addonVersion: '1.2.3' }) })).toEqual([{ id: 'version', value: '1.2.3' }, { id: 'providedBy', value: 'addon-x' }])
    }
  })
})

describe('appShortVersion', () => {
  const base = { shellVersion: '1.0.9' }
  it('plugin: the version before +; viewer: the shell version; others: the addon version, — when unknown', () => {
    expect(appShortVersion({ ...base, info: info(plugin(6)) })).toBe('0.1.51')
    expect(appShortVersion({ ...base, info: info({ kind: 'web', path: '/viewer/dominevo', auth: 'session-cookie' }) })).toBe('1.0.9')
    expect(appShortVersion({ ...base, info: info({ kind: 'native', route: '/media' }) })).toBe('—')
    expect(appShortVersion({ ...base, info: info({ kind: 'native', route: '/media' }, { addonVersion: '1.2.3' }) })).toBe('1.2.3')
  })
  it('never shows the addon id as a version, for any non-plugin entry kind', () => {
    const entries = [
      { kind: 'web', path: '/docs', auth: 'handoff' },
      { kind: 'addon-page', pageId: 'admin' },
      { kind: 'native', route: '/media' },
    ] as const
    for (const entry of entries) {
      const shown = appShortVersion({ ...base, info: info(entry, { addonId: 'addon-admin' }) })
      expect(shown).toBe('—')
      expect(shown).not.toContain('addon-')
    }
  })
})

describe('hubVersionOf / parseAppInfos', () => {
  it('reads serverVersion when present and null otherwise', () => {
    expect(hubVersionOf({ serverVersion: ' 0.9.4 ' })).toBe('0.9.4')
    expect(hubVersionOf({ serverName: { name: 'x' } })).toBeNull()
    expect(hubVersionOf({ serverVersion: '' })).toBeNull()
    expect(hubVersionOf(null)).toBeNull()
  })
  it('keeps addonVersion at the boundary when a string, drops it otherwise', () => {
    const app = { id: 'a', label: { key: 'k', fallback: 'A' }, entry: { kind: 'native', route: '/a' } }
    const parsed = parseAppInfos([{ addonId: 'x', addonVersion: '1.2.3', app }, { addonId: 'y', app }, { addonId: 'z', addonVersion: 7, app }])
    expect(parsed?.map((p) => p.addonVersion)).toEqual(['1.2.3', undefined, undefined])
  })
})
