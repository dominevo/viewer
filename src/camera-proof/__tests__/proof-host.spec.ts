import { describe, expect, it, vi } from 'vitest'

import { createHostRequire, HOST_MODULE_IDS } from '../../plugins/host-registry.js'
import { withShellCore } from '../proof-host.js'
import { SHELL_CORE_PREFIX, SHELL_MODULES, SHELL_PACKAGES } from '../shell-core.js'

const react = { marker: 'react' }
const store = { marker: 'store' }
const base = createHostRequire({ react })

describe('the require of the camera page bundle', () => {
  it('answers a shell module by its prefixed id, a package by its own, and the rest from the plugin registry', () => {
    const svg = {}
    const require = withShellCore(base, { modules: { 'store/x': () => store }, packages: { 'react-native-svg': () => svg }, onLoadError: () => undefined })
    expect(require(`${SHELL_CORE_PREFIX}store/x`)).toBe(store)
    expect(require('react-native-svg')).toBe(svg)
    expect(require('react')).toBe(react)
  })

  it('loads a module only when it is asked for', () => {
    const load = vi.fn(() => store)
    const require = withShellCore(base, { modules: { 'store/x': load }, packages: {}, onLoadError: () => undefined })
    expect(load).not.toHaveBeenCalled()
    require(`${SHELL_CORE_PREFIX}store/x`)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a package this binary lacks fails by name, is logged, and leaves the others alone', () => {
    const onLoadError = vi.fn()
    const missing = (): unknown => {
      throw new Error('no native side')
    }
    const require = withShellCore(base, { modules: { 'store/x': () => store }, packages: { 'react-native-webrtc': missing }, onLoadError })
    expect(() => require('react-native-webrtc')).toThrow('module react-native-webrtc is not available in this build of the app')
    expect(onLoadError).toHaveBeenCalledWith('react-native-webrtc', expect.any(Error))
    expect(require(`${SHELL_CORE_PREFIX}store/x`)).toBe(store)
  })

  it('refuses a shell module that is not listed, inherited keys included', () => {
    const require = withShellCore(base, { modules: {}, packages: {}, onLoadError: () => undefined })
    expect(() => require(`${SHELL_CORE_PREFIX}store/none`)).toThrow('store/none')
    expect(() => require(`${SHELL_CORE_PREFIX}toString`)).toThrow('toString')
  })
})

describe('what an addon can ask for', () => {
  it('has neither the shell modules nor the packages only the proof has', () => {
    const offered: readonly string[] = HOST_MODULE_IDS
    expect(Object.keys(SHELL_PACKAGES).filter((id) => offered.includes(id))).toEqual([])
    expect(offered.some((id) => id.startsWith(SHELL_CORE_PREFIX))).toBe(false)
    for (const id of [`${SHELL_CORE_PREFIX}store/settings-store`, 'react-native-reanimated']) expect(() => base(id)).toThrow('is not provided by this app')
    expect(Object.keys(SHELL_MODULES).length).toBeGreaterThan(0)
  })
})
