import { describe, expect, it } from 'vitest'
import { nativeAppVersion } from '../native-app-version.js'

describe('nativeAppVersion', () => {
  it('reports the native runtime, not the OTA-bumped bundle version', () => {
    expect(nativeAppVersion({ os: 'ios', runtimeVersion: '0.1.82', bundleVersion: '0.1.83' })).toBe('0.1.82')
    expect(nativeAppVersion({ os: 'android', runtimeVersion: '0.1.82', bundleVersion: '0.1.83' })).toBe('0.1.82')
  })
  it('falls back to the bundle version when no runtime is known, and on web', () => {
    expect(nativeAppVersion({ os: 'ios', runtimeVersion: null, bundleVersion: '0.1.83' })).toBe('0.1.83')
    expect(nativeAppVersion({ os: 'ios', runtimeVersion: ' ', bundleVersion: '0.1.83' })).toBe('0.1.83')
    expect(nativeAppVersion({ os: 'web', runtimeVersion: '0.1.82', bundleVersion: '0.1.83' })).toBe('0.1.83')
    expect(nativeAppVersion({ os: 'ios', runtimeVersion: undefined, bundleVersion: undefined })).toBe('')
  })
})
