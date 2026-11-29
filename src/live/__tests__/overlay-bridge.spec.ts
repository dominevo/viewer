import { describe, it, expect } from 'vitest'
import { deviceInfoEmbedFor, embedCallScript, sameReservedSlots } from '../overlay-bridge.js'

describe('sameReservedSlots', () => {
  it('equal sizes are the same, whatever the key order', () => {
    expect(
      sameReservedSlots(
        { 'bottom-left': { width: 40, height: 80 }, 'bottom-right': { width: 40, height: 40 } },
        { 'bottom-right': { width: 40, height: 40 }, 'bottom-left': { width: 40, height: 80 } },
      ),
    ).toBe(true)
  })
  it('a changed size, a new anchor or a dropped anchor is a change', () => {
    const a = { 'bottom-left': { width: 40, height: 80 } } as const
    expect(sameReservedSlots(a, { 'bottom-left': { width: 40, height: 90 } })).toBe(false)
    expect(sameReservedSlots(a, { ...a, 'top-left': { width: 10, height: 10 } })).toBe(false)
    expect(sameReservedSlots(a, {})).toBe(false)
  })
  it('nothing equals nothing', () => {
    expect(sameReservedSlots({}, {})).toBe(true)
  })
})

describe('deviceInfoEmbedFor', () => {
  it('forwards the facts of THIS device the page cannot read', () => {
    expect(deviceInfoEmbedFor('it-IT', null, null)).toEqual({ locale: 'it-IT', battery: null, network: null })
  })
})

describe('embedCallScript', () => {
  it('calls the page API with the value as JSON, so a quote in a label cannot break out', () => {
    const script = embedCallScript('setOverlay', { cameraName: "a'b\"c" })
    expect(script).toContain('window.__dominevoEmbed')
    expect(script).toContain('setOverlay')
    expect(script).toContain(JSON.stringify({ cameraName: "a'b\"c" }))
  })
})
