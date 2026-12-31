/** Which build opens when the installed app is too old for one of them (planning#909). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeModules } from 'react-native'

import { setTestPlatform } from '../../testing/platform-control.js'
import { missingModules } from '../../plugins/binary-modules.js'
import { parseAppInfos, type RnPluginEntry } from '../app-catalog.js'
import { appCompat } from '../app-versions.js'
import { offerBuilds, type OfferOptions } from '../build-choice.js'

const linked = vi.hoisted(() => new Set<string>())
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: (name: string) => (linked.has(name) ? {} : null) }))

const STABLE = { native: 's.js', web: 'w.js', hostApi: 5, version: '0.2.3' }
const BETA = { native: 'b.js', web: 'w.js', hostApi: 5, version: '0.3.0' }

function follow(entry: Record<string, unknown>, beta: boolean, over: Partial<OfferOptions> = {}): RnPluginEntry {
  const apps = parseAppInfos([{ addonId: 'a', app: { id: 'cal', label: { key: 'k', fallback: 'Calendar' }, entry: { kind: 'rn-plugin', ...entry } } }]) ?? []
  const catalog = offerBuilds({ status: 'answered', apps }, { beta, platform: 'ios', hostApi: 5, missingModules: (names) => names.filter((n) => n === 'gone'), ...over })
  const found = catalog.status === 'answered' ? catalog.apps[0]?.app.entry : undefined
  if (found?.kind !== 'rn-plugin') throw new Error('no app')
  return found
}

describe('a beta this app cannot run', () => {
  it('gives way to the stable one, and the person is told that a newer one needs an app update', () => {
    for (const beta of [{ ...BETA, hostApi: 6 }, { ...BETA, nativeModules: ['react', 'gone'] }]) {
      const entry = follow({ ...STABLE, beta }, true)
      expect(entry).toMatchObject({ version: '0.2.3', track: 'stable', needsApp: { version: '0.3.0', followed: false } })
      expect(appCompat(entry, 5)).toBe('needs-app-update')
    }
  })
  it('with the switch off is not even mentioned', () => {
    const entry = follow({ ...STABLE, beta: { ...BETA, hostApi: 6 } }, false)
    expect(entry.needsApp).toBeUndefined()
    expect(appCompat(entry, 5)).toBe('ok')
  })
})

describe('a stable build this app cannot run', () => {
  it('gives way to a beta with the switch on', () => {
    expect(follow({ ...STABLE, version: '0.4.0', hostApi: 6, beta: BETA }, true)).toMatchObject({ version: '0.3.0', track: 'beta', needsApp: { version: '0.4.0', followed: false } })
  })
  it('never to a beta with the switch off: what the phone holds stays', () => {
    expect(follow({ ...STABLE, hostApi: 6, beta: BETA }, false)).toMatchObject({ version: '0.2.3', track: 'stable', needsApp: { followed: true, missing: [] } })
  })
  it('names the modules it lacks', () => {
    expect(follow({ ...STABLE, nativeModules: ['react', 'gone'] }, false).needsApp?.missing).toEqual(['gone'])
  })
})

it('the other build is offered for a phone where the first does not work, and only one this app can run and may follow', () => {
  expect(follow({ ...STABLE, beta: BETA }, true)).toMatchObject({ version: '0.3.0', fallback: { version: '0.2.3', track: 'stable' } })
  expect(follow({ ...STABLE, hostApi: 6, beta: BETA }, true).fallback).toBeUndefined()
  expect(follow({ ...STABLE, beta: BETA }, false).fallback).toBeUndefined()
})
it('an older build passed over is not news', () => {
  expect(follow({ ...STABLE, hostApi: 6, beta: BETA }, true).needsApp).toBeUndefined()
})
it('names that cannot be read ask for nothing', () => {
  expect(follow({ ...STABLE, nativeModules: 'gone' }, false).needsApp).toBeUndefined()
})

describe('what the installed app has', () => {
  afterEach(() => {
    setTestPlatform('ios')
    Reflect.deleteProperty(NativeModules, 'VolumeManager')
    linked.clear()
  })
  it('the media device module is missing from a binary built before it, and there once it is linked', () => {
    expect(missingModules(['dominevo-media-device'])).toEqual(['dominevo-media-device'])
    linked.add('DominevoMediaDevice')
    expect(missingModules(['dominevo-media-device'])).toEqual([])
  })
  it('a module this app does not know, or whose native code the binary lacks, is missing', () => {
    expect(missingModules(['react', 'react-native-webview', 'react-native-svg'])).toEqual([])
    expect(missingModules(['react-native-maps', 'expo-screen-orientation', 'react-native-volume-manager'])).toEqual(['react-native-maps', 'expo-screen-orientation', 'react-native-volume-manager'])
    Reflect.set(NativeModules, 'VolumeManager', {})
    expect(missingModules(['react-native-volume-manager'])).toEqual([])
  })
  it('a browser is not asked for native code', () => {
    setTestPlatform('web')
    expect(missingModules(['expo-screen-orientation'])).toEqual([])
  })
})
