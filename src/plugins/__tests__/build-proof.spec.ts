/** What a signature speaks for travels from the hub's list to the build that is asked for (planning#909). */
import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppInfo } from '../../apps/app-catalog.js'
import { offerBuilds } from '../../apps/build-choice.js'
import { pluginApps } from '../app-build-updater.js'
import { pluginRefOf, type PluginRef } from '../plugin-ref.js'

const hex = (c: string): string => c.repeat(64)
const STABLE = { native: 's/n.js', web: 's/w.js', hostApi: 1, version: '0.2.3+aaa', signature: { keyId: 'apps-1', value: 'c3RhYmxl' } }
const BETA = { native: 'b/n.js', web: 'b/w.js', hostApi: 2, version: '0.3.0+bbb', signature: { keyId: 'apps-2', value: 'YmV0YQ==' } }
const FILES = { 's/n.js': { sha256: hex('1'), bytes: 1 }, 's/w.js': { sha256: hex('2'), bytes: 1 }, 'b/n.js': { sha256: hex('3'), bytes: 1 }, 'b/w.js': { sha256: hex('4'), bytes: 1 } }

const infos = (entry: Record<string, unknown>, assets?: Record<string, unknown>): readonly AppInfo[] =>
  parseAppInfos([{ addonId: 'addon-cal', ...(assets === undefined ? {} : { assets }), app: { id: 'calendar', label: { key: 'k', fallback: 'Calendar' }, entry: { kind: 'rn-plugin', ...entry } } }]) ?? []

function refOf(apps: readonly AppInfo[], platform = 'ios'): PluginRef {
  const offered = offerBuilds({ status: 'answered', apps }, { beta: true, platform, hostApi: 5, missingModules: () => [] })
  const [info] = pluginApps(offered.status === 'answered' ? offered.apps : [])
  if (info === undefined) throw new Error('expected an app')
  return pluginRefOf({ hubId: 'h', addonId: info.addonId, appId: info.app.id, entry: info.app.entry, assets: info.assets, platform, serverUrl: 'https://hub', token: null })
}
const SIGNED_BETA = { addonId: 'addon-cal', appId: 'calendar', version: BETA.version, hostApi: 2, nativeSha256: hex('3'), webSha256: hex('4'), signature: BETA.signature }
const SIGNED_STABLE = { addonId: 'addon-cal', appId: 'calendar', version: STABLE.version, hostApi: 1, nativeSha256: hex('1'), webSha256: hex('2'), signature: STABLE.signature }

describe('what is signed', () => {
  it('reaches the build that is asked for, and the other build with its own', () => {
    for (const platform of ['ios', 'web']) {
      const ref = refOf(infos({ ...STABLE, beta: BETA }, FILES), platform)
      expect(ref.signed).toEqual(SIGNED_BETA)
      expect(ref.fallback?.signed).toEqual(SIGNED_STABLE)
    }
  })
  it('is still there when the saved list is read again, also for an app with only a beta', () => {
    const again = (apps: readonly AppInfo[]): readonly AppInfo[] => parseAppInfos(JSON.parse(JSON.stringify(apps))) ?? []
    expect(refOf(again(infos({ ...STABLE, beta: BETA }, FILES))).signed).toEqual(SIGNED_BETA)
    expect(refOf(again(infos({ beta: BETA }, FILES))).signed).toEqual(SIGNED_BETA)
  })
  it('names a digest nobody gave as missing', () => {
    expect(refOf(infos(STABLE)).signed).toEqual({ ...SIGNED_STABLE, nativeSha256: null, webSha256: null })
    expect(refOf(infos(STABLE, { 's/n.js': FILES['s/n.js'] })).signed).toEqual({ ...SIGNED_STABLE, webSha256: null })
  })
})

it('a signature as long as they are made is read', () => {
  const signature = { keyId: 'k'.repeat(64), value: 'A'.repeat(88) }
  expect(refOf(infos({ ...STABLE, signature }, FILES)).signed.signature).toEqual(signature)
})
it('a signature that cannot be read is none, and the app stays in the list', () => {
  for (const signature of [undefined, null, 'x', 7, [], {}, { keyId: 'apps-1' }, { value: 'x' }, { keyId: '', value: 'x' }, { keyId: 'apps-1', value: '' }, { keyId: 1, value: 2 }, { keyId: 'k'.repeat(65), value: 'x' }, { keyId: 'apps-1', value: 'A'.repeat(89) }]) {
    const apps = infos({ ...STABLE, signature, beta: { ...BETA, signature } }, FILES)
    expect(apps).toHaveLength(1)
    const ref = refOf(apps)
    expect(ref.signed).toEqual({ ...SIGNED_BETA, signature: null })
    expect(ref.fallback?.signed.signature).toBeNull()
  }
})
