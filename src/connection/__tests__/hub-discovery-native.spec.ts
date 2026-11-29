import { NativeModules } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  const state = { deviceListeners: 0, scans: 0, instances: 0 }
  class FakeZeroconf {
    private handlers: Record<string, ((arg: never) => void)[]> = {}
    constructor() {
      state.instances += 1
      this.addDeviceListeners()
    }
    addDeviceListeners() {
      state.deviceListeners += 8
    }
    removeDeviceListeners() {
      state.deviceListeners = Math.max(0, state.deviceListeners - 8)
    }
    on(event: string, fn: (arg: never) => void) {
      this.handlers[event] = [...(this.handlers[event] ?? []), fn]
    }
    removeAllListeners() {
      this.handlers = {}
    }
    scan() {
      state.scans += 1
    }
    stop() {}
    checkLocalNetworkAccess() {
      return Promise.resolve('granted' as const)
    }
  }
  return { state, FakeZeroconf }
})

vi.mock('react-native-zeroconf', () => ({ default: fake.FakeZeroconf }))


const modules: Record<string, unknown> = NativeModules
async function load() {
  vi.resetModules()
  return (await import('../hub-discovery.native.js')).createHubBrowser
}

beforeEach(() => {
  fake.state.deviceListeners = 0
  fake.state.scans = 0
  fake.state.instances = 0
  modules['RNZeroconf'] = {}
})

describe('the native hub browse', () => {
  it('leaves no device-event listener behind after stop, however many searches ran', async () => {
    const createHubBrowser = await load()
    for (let i = 0; i < 3; i += 1) {
      const browser = createHubBrowser?.()
      browser?.start({ onService: () => undefined, onError: () => undefined })
      browser?.stop()
    }
    expect(fake.state.scans).toBe(3)
    expect(fake.state.deviceListeners).toBe(0)
  })

  it('is fail-soft in a binary without the native module: imports, offers no browse', async () => {
    delete modules['RNZeroconf']
    expect(await load()).toBeNull()
    expect(fake.state.instances).toBe(0)
  })
})
