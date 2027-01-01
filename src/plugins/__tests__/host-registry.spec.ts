import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { HOST_API, HOST_MODULE_IDS, createHostRequire } from '../host-registry.js'

describe('host registry', () => {
  const react = { marker: 'react' }
  const require = createHostRequire({ react })

  it('says the same version in the contract and in its own comment', () => {
    const doc = readFileSync(new URL('../../../docs/plugin-host-api.md', import.meta.url), 'utf8')
    const registry = readFileSync(new URL('../host-registry.ts', import.meta.url), 'utf8')
    expect(doc).toContain(`# Plugin host API (version ${HOST_API})`)
    expect(doc).toContain(`accepts bundles declaring \`hostApi\` 1 to ${HOST_API} and refuses ${HOST_API + 1}`)
    expect(doc).toContain(`(a number, \`<= ${HOST_API}\` here)`)
    expect(registry).toContain(`at host API 2 to ${HOST_API} `)
  })

  it('is host API 38 and lists the contract ids', () => {
    expect(HOST_API).toBe(38)
    expect([...HOST_MODULE_IDS]).toEqual([
      'react',
      'react-native',
      'react-native-video',
      'expo-image',
      'react-native-safe-area-context',
      'expo-linear-gradient',
      '@tanstack/react-query',
      '@react-navigation/native',
      '@react-navigation/native-stack',
      '@dominevo/viewer-kit',
      '@react-native-async-storage/async-storage',
      'expo-screen-orientation',
      'react-native-volume-manager',
      'react-native-webview',
      'react-native-svg',
      'dominevo-media-device',
    ])
  })

  it('returns the registered module itself', () => {
    expect(require('react')).toBe(react)
  })

  it('refuses an unknown id by name and host API', () => {
    expect(() => require('lodash')).toThrow('module lodash is not provided by this app (host API 38)')
  })

  it('does not resolve inherited object keys', () => {
    expect(() => require('toString')).toThrow('is not provided by this app')
    expect(() => require('__proto__')).toThrow('is not provided by this app')
  })
})

describe('lazy native modules', () => {
  it('a module the binary lacks fails only the plugin that requires it, and is logged', () => {
    const errors: string[] = []
    const require = createHostRequire(
      { react: { ok: true } },
      {
        'expo-screen-orientation': () => {
          throw new Error('native module missing')
        },
        'react-native-volume-manager': () => ({ loaded: true }),
      },
      (id) => errors.push(id),
    )
    expect(require('react')).toEqual({ ok: true })
    expect(() => require('expo-screen-orientation')).toThrow('module expo-screen-orientation is not available in this build of the app')
    expect(errors).toEqual(['expo-screen-orientation'])
    expect(require('react-native-volume-manager')).toEqual({ loaded: true })
  })

  it('react-native-webview is lazy: a web build that cannot provide it fails by name, other modules keep working', () => {
    const errors: string[] = []
    const require = createHostRequire({ react: 1 }, { 'react-native-webview': () => { throw new Error('no web build') } }, (id) => errors.push(id))
    expect(() => require('react-native-webview')).toThrow('module react-native-webview is not available in this build of the app (host API 38)')
    expect(errors).toEqual(['react-native-webview'])
    expect(require('react')).toBe(1)
  })

  it('loads a lazy module once', () => {
    let loads = 0
    const require = createHostRequire({}, { 'react-native-volume-manager': () => ({ n: (loads += 1) }) })
    expect(require('react-native-volume-manager')).toBe(require('react-native-volume-manager'))
    expect(loads).toBe(1)
  })
})
