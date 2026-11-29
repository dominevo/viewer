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

import { createHubBrowser } from '../hub-discovery.native.js'

beforeEach(() => {
  fake.state.deviceListeners = 0
})

describe('the native hub browse', () => {
  it('leaves no device-event listener behind after stop, however many searches ran', () => {
    for (let i = 0; i < 3; i += 1) {
      const browser = createHubBrowser?.()
      browser?.start({ onService: () => undefined, onError: () => undefined })
      browser?.stop()
    }
    expect(fake.state.scans).toBe(3)
    expect(fake.state.deviceListeners).toBe(0)
  })
})
