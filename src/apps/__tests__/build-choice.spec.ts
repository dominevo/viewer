/** Which of an app's builds this install follows: "Beta updates" chooses, for every app together (planning#909). */
import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppCatalog, type AppInfo, type RnPluginEntry } from '../app-catalog.js'
import { offerBuilds, waitsForTrack } from '../build-choice.js'

const ANY = { hostApi: 1, missingModules: () => [] }
const SHA = (c: string): string => c.repeat(64)
const STABLE = { native: 's/n.js', web: 's/w.js', hostApi: 1, version: '0.2.3+aaa' }
const BETA = { native: 'b/n.js', web: 'b/w.js', hostApi: 1, version: '0.3.0+bbb' }

function infosOf(entry: Record<string, unknown>, assets?: Record<string, unknown>): readonly AppInfo[] {
  return parseAppInfos([{ addonId: 'addon-cal', ...(assets === undefined ? {} : { assets }), app: { id: 'calendar', label: { key: 'k', fallback: 'Calendar' }, icon: { kind: 'glyph', name: 'x' }, entry: { kind: 'rn-plugin', ...entry }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } }]) ?? []
}
const listOf = (entry: Record<string, unknown>, assets?: Record<string, unknown>): AppCatalog => ({ status: 'answered', apps: infosOf(entry, assets) })

function offered(entry: Record<string, unknown>, beta: boolean, assets?: Record<string, unknown>): RnPluginEntry | null {
  const catalog = offerBuilds(listOf(entry, assets), { beta, platform: 'ios', ...ANY })
  const found = catalog.status === 'answered' ? catalog.apps[0]?.app.entry : undefined
  return found?.kind === 'rn-plugin' ? found : null
}

describe('the switch', () => {
  it('off: the stable build, and nothing downstream can even name the beta', () => {
    const entry = offered({ ...STABLE, beta: BETA }, false)
    expect(entry).toMatchObject({ ...STABLE, track: 'stable' })
    expect(JSON.stringify(entry)).not.toContain('0.3.0')
    expect(JSON.stringify(entry)).not.toContain('b/n.js')
  })
  it('on: the beta', () => {
    expect(offered({ ...STABLE, beta: BETA }, true)).toMatchObject({ ...BETA, track: 'beta' })
  })
  it('on, for an app with no beta (every app of today): the stable build', () => {
    expect(offered(STABLE, true)).toMatchObject({ ...STABLE, track: 'stable' })
  })
})

describe('beta means the newer of the two', () => {
  it('a beta left behind by a newer stable is not taken', () => {
    expect(offered({ ...STABLE, version: '0.10.0+aaa', beta: { ...BETA, version: '0.9.0+bbb' } }, true)).toMatchObject({ version: '0.10.0+aaa', track: 'stable' })
  })
  it('the same version with other bytes is the beta: it was built to be tried', () => {
    expect(offered({ ...STABLE, beta: { ...BETA, version: '0.2.3+bbb' } }, true)?.track).toBe('beta')
  })
  it('a prerelease has an order too: numbers by value, the release after all of them', () => {
    const track = (stable: string, beta: string): string | undefined => offered({ ...STABLE, version: stable, beta: { ...BETA, version: beta } }, true)?.track
    expect(track('0.3.0-beta.5', '0.3.0-beta.4')).toBe('stable')
    expect(track('0.3.0-beta.10+x', '0.3.0-beta.9+y')).toBe('stable')
    expect(track('0.3.0-beta.4', '0.3.0-beta.5')).toBe('beta')
    expect(track('0.3.0-rc.1', '0.3.0-beta.5')).toBe('stable')
    expect(track('0.3.0-beta', '0.3.0-beta.1')).toBe('beta')
    expect(track('0.3.0', '0.3.0-beta.5')).toBe('stable')
  })
  it('a promoted beta is the stable build: the same bytes', () => {
    const same = { sha256: SHA('a'), bytes: 1 }
    expect(offered({ ...STABLE, beta: BETA }, true, { 's/n.js': same, 'b/n.js': same })?.track).toBe('stable')
  })
  it('a beta whose file the hub cannot read stays the choice while the stable one is no newer', () => {
    expect(offered({ ...STABLE, beta: BETA }, true, { 's/n.js': { sha256: SHA('a'), bytes: 1 } })?.track).toBe('beta')
  })
})

describe('an app that exists only as beta', () => {
  it('is offered with the switch on, and is not in the list with it off', () => {
    expect(offered({ beta: BETA }, true)).toMatchObject({ ...BETA, track: 'beta' })
    expect(offerBuilds(listOf({ beta: BETA }), { beta: false, platform: 'ios', ...ANY })).toEqual({ status: 'answered', apps: [] })
  })
  it('stays one when the saved list is read again', () => {
    const again = parseAppInfos(JSON.parse(JSON.stringify(infosOf({ beta: BETA })))) ?? []
    expect(offerBuilds({ status: 'answered', apps: again }, { beta: false, platform: 'ios', ...ANY })).toEqual({ status: 'answered', apps: [] })
  })
  it('without a build at all it is no app', () => {
    expect(infosOf({ beta: { native: 'x' } })).toEqual([])
  })
})

describe('what the hub does not check', () => {
  it('a beta that cannot be read is no beta, and the stable one is untouched', () => {
    for (const beta of ['yes', null, {}, { ...BETA, hostApi: '1' }, { ...BETA, native: '' }]) expect(offered({ ...STABLE, beta }, true)).toMatchObject({ ...STABLE, track: 'stable' })
  })
  it('a signature is ignored', () => {
    expect(offered({ ...STABLE, signature: { keyId: 'k', value: 'v' } }, true)).toMatchObject({ ...STABLE, track: 'stable' })
  })
})

describe('before the settings are read', () => {
  it('only a list where the switch matters has to wait', () => {
    expect(waitsForTrack(listOf(STABLE))).toBe(false)
    expect(waitsForTrack(listOf({ ...STABLE, beta: BETA }))).toBe(true)
    expect(waitsForTrack({ status: 'pending' })).toBe(false)
  })
})

it('an app that is no bundle passes through', () => {
  const catalog: AppCatalog = { status: 'answered', apps: parseAppInfos([{ addonId: 'a', app: { id: 'm', label: { key: 'k', fallback: 'M' }, entry: { kind: 'native', route: '/media' } } }]) ?? [] }
  expect(offerBuilds(catalog, { beta: true, platform: 'ios', ...ANY })).toBe(catalog)
})
