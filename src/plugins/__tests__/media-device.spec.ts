/** `dominevo-media-device` as an app's own screen reaches it (planning#1762). */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { createMediaDevice, type NativeMediaDevice, type OutputChange } from '../../../modules/dominevo-media-device/src/media-device.js'
import { createHostRequire } from '../host-registry.js'
import { mediaDeviceFor, mediaDeviceStub } from '../media-device-host.js'

function fakeNative() {
  const calls: string[] = []
  const listeners = new Set<(change: OutputChange) => void>()
  const native: NativeMediaDevice = {
    getBrightness: async () => 0.4,
    setBrightness: async (value) => void calls.push(`set ${value}`),
    restoreBrightness: async () => void calls.push('restore'),
    addListener: (event, listener) => {
      calls.push(`listen ${event}`)
      listeners.add(listener)
      return {
        remove: () => {
          calls.push('unlisten')
          listeners.delete(listener)
        },
      }
    },
  }
  return { native, calls, emit: (change: OutputChange) => listeners.forEach((listener) => listener(change)) }
}

describe('createMediaDevice', () => {
  it('is nothing on a binary without the native part', () => {
    expect(createMediaDevice(null)).toBeNull()
  })

  it('hands the four functions to the native module, detached from their object', async () => {
    const { native, calls } = fakeNative()
    const device = createMediaDevice(native)
    if (device === null) throw new Error('no device')
    const { getBrightness, setBrightness, restoreBrightness } = device
    await expect(getBrightness()).resolves.toBe(0.4)
    await setBrightness(0.7)
    await restoreBrightness()
    expect(calls).toEqual(['set 0.7', 'restore'])
  })

  it('an output listener hears what the native side says until it is removed, and is removed once', () => {
    const { native, calls, emit } = fakeNative()
    const heard: OutputChange[] = []
    const subscription = createMediaDevice(native)?.addOutputListener((change) => heard.push(change))
    emit({ connected: true, kind: 'bluetooth' })
    subscription?.remove()
    subscription?.remove()
    emit({ connected: false, kind: 'bluetooth' })
    expect(heard).toEqual([{ connected: true, kind: 'bluetooth' }])
    expect(calls).toEqual(['listen onOutputChange', 'unlisten'])
  })
})

describe('the host module', () => {
  it('a binary without the native part fails the import by name, and nothing else', () => {
    const errors: string[] = []
    const require = createHostRequire({ react: 1 }, { 'dominevo-media-device': () => mediaDeviceFor('ios', () => null) }, (id) => errors.push(id))
    expect(() => require('dominevo-media-device')).toThrow('module dominevo-media-device is not available in this build of the app')
    expect(errors).toEqual(['dominevo-media-device'])
    expect(require('react')).toBe(1)
  })

  it('gives the native module off the web, and on the web no-ops without reading it', async () => {
    const device = createMediaDevice(fakeNative().native)
    expect(mediaDeviceFor('android', () => device)).toBe(device)
    let read = false
    const web = mediaDeviceFor('web', () => {
      read = true
      return device
    })
    expect(web).toBe(mediaDeviceStub)
    expect(read).toBe(false)
    await expect(web.setBrightness(1)).resolves.toBeUndefined()
    await expect(web.restoreBrightness()).resolves.toBeUndefined()
    web.addOutputListener(() => undefined).remove()
  })

  it('is registered lazily, under exactly its id', () => {
    const source = readFileSync(new URL('../host-modules.ts', import.meta.url), 'utf8')
    const lazy = source.slice(source.indexOf('const LAZY'), source.indexOf('let shared'))
    expect(lazy).toContain("'dominevo-media-device': () => mediaDevice()")
    expect(source).toContain("require('../../modules/dominevo-media-device/src/index').default")
    // Each frame gets its own hold on it (`frame-media-device.ts`).
    expect(source).toContain('held.wrap(mediaDevice())')
  })
})
