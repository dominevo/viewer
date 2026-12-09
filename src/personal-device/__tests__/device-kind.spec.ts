import { describe, expect, it } from 'vitest'
import { DEVICE_CLASS, detectDeviceKind } from '../device-kind.js'

const facts = { deviceClass: null, manufacturer: null, osName: null, isPad: false }

describe('detectDeviceKind', () => {
  it('detects phone, tablet, e-reader, watch and other without asking', () => {
    expect(detectDeviceKind({ ...facts, deviceClass: DEVICE_CLASS.phone })).toBe('phone')
    expect(detectDeviceKind({ ...facts, deviceClass: DEVICE_CLASS.tablet })).toBe('tablet')
    expect(detectDeviceKind({ ...facts, isPad: true })).toBe('tablet')
    expect(detectDeviceKind({ ...facts, deviceClass: DEVICE_CLASS.tablet, manufacturer: 'ONYX' })).toBe('e-reader')
    expect(detectDeviceKind({ ...facts, osName: 'Wear OS' })).toBe('watch')
    expect(detectDeviceKind({ ...facts, deviceClass: DEVICE_CLASS.tv })).toBe('other')
  })
})
