/** What an app's frame holds of the phone goes back when the frame closes or loses its place (planning#1762). */
import { describe, expect, it } from 'vitest'

import type { MediaDeviceApi, OutputChange } from '../../../modules/dominevo-media-device/src/media-device.js'
import { createFrameMediaDevice, type ForegroundState } from '../frame-media-device.js'

function phone() {
  const calls: string[] = []
  const listeners = new Set<(change: OutputChange) => void>()
  const real: MediaDeviceApi = {
    getBrightness: async () => 0.4,
    setBrightness: async (value) => {
      if (Number.isNaN(value)) throw new Error('not a number')
      calls.push(`set ${value}`)
    },
    restoreBrightness: async () => void calls.push('restore'),
    addOutputListener: (listener) => {
      listeners.add(listener)
      return { remove: () => void listeners.delete(listener) }
    },
  }
  return { real, calls, listeners, emit: () => listeners.forEach((listener) => listener({ connected: true, kind: 'wired' })) }
}

function foreground() {
  const heard = new Set<(state: string) => void>()
  const app: ForegroundState & { move(next: string): void; readonly watching: () => number } = {
    currentState: 'active',
    addEventListener: (_type, listener) => {
      heard.add(listener)
      return { remove: () => void heard.delete(listener) }
    },
    move(next) {
      app.currentState = next
      heard.forEach((listener) => listener(next))
    },
    watching: () => heard.size,
  }
  return app
}

function frame(platform = 'ios') {
  const device = phone()
  const app = foreground()
  const held = createFrameMediaDevice(platform, app)
  return { ...device, app, held, api: held.wrap(device.real) }
}

describe('a frame that closes', () => {
  it('gives the brightness back and takes its listeners away, and hears nothing asked after', async () => {
    const { api, held, calls, listeners, app } = frame()
    await api.setBrightness(1)
    api.addOutputListener(() => undefined)
    held.close()
    expect(calls).toEqual(['set 1', 'restore'])
    expect(listeners.size).toBe(0)
    expect(app.watching()).toBe(0)
    await api.setBrightness(0.5)
    api.addOutputListener(() => undefined)
    await api.restoreBrightness()
    expect(calls).toEqual(['set 1', 'restore'])
    expect(listeners.size).toBe(0)
  })

  it('that never set the brightness restores nothing: the level may be another frame\'s', () => {
    const { held, calls } = frame()
    held.close()
    expect(calls).toEqual([])
  })
})

describe('a frame that loses its place', () => {
  it('gives the brightness back and stops listening; shown again it listens again, at the phone\'s level', async () => {
    const { api, held, calls, listeners, emit, app } = frame()
    const heard: OutputChange[] = []
    api.addOutputListener((change) => heard.push(change))
    await api.setBrightness(1)
    held.setShown(false)
    expect(calls).toEqual(['set 1', 'restore'])
    expect(listeners.size).toBe(0)
    await api.setBrightness(0.5)
    held.setShown(true)
    app.move('inactive')
    app.move('active')
    emit()
    expect(heard).toHaveLength(1)
    expect(calls).toEqual(['set 1', 'restore'])
  })

  it('a listener removed while hidden does not come back', () => {
    const { api, held, listeners } = frame()
    const subscription = api.addOutputListener(() => undefined)
    held.setShown(false)
    subscription.remove()
    held.setShown(true)
    expect(listeners.size).toBe(0)
  })
})

describe('back to active', () => {
  it('an iPhone gets the last level of the open app again', async () => {
    const { api, calls, app } = frame()
    await api.setBrightness(0.2)
    await api.setBrightness(0.9)
    app.move('inactive')
    app.move('active')
    expect(calls).toEqual(['set 0.2', 'set 0.9', 'set 0.9'])
  })

  it('not one the app restored, one refused, or one asked while the app was not active', async () => {
    const { api, calls, app } = frame()
    await api.setBrightness(1)
    await api.restoreBrightness()
    await expect(api.setBrightness(Number.NaN)).rejects.toThrow()
    app.move('background')
    await api.setBrightness(0.3)
    app.move('active')
    expect(calls).toEqual(['set 1', 'restore', 'set 0.3'])
  })

  it('Android keeps its window level by itself', async () => {
    const { api, calls, app } = frame('android')
    await api.setBrightness(1)
    app.move('background')
    app.move('active')
    expect(calls).toEqual(['set 1'])
  })
})
