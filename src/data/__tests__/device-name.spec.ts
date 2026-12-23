/**
 * The viewer copy of the device-name rule. The byte check
 * (`scripts/check-device-name-in-sync.ts` in dominevo-server) is the parity
 * with the canonical file. These cases are the two branches a screen will
 * hit first: the only meaningful child of a container, and a siren under a
 * camera (the camera is not a container, so the line stays `camera · noun`).
 * The ten hub rows live next to the canonical function.
 */
import { describe, expect, it } from 'vitest'
import { formatDeviceName, type DeviceNameFields, type DeviceNameNouns } from '../device-name'

const NOUNS: DeviceNameNouns = {
  shortNoun(role, type) {
    if (role === 'motion-sensor') return 'Movimento'
    if (type === 'siren') return 'Sirena'
    return type
  },
  isStockPhrase(text, role, type) {
    if (role === 'motion-sensor' && text.toLowerCase() === 'motion') return true
    if (type === 'siren' && text.toLowerCase() === 'siren') return true
    return false
  },
}

function device(partial: DeviceNameFields): DeviceNameFields {
  return partial
}

describe('viewer device-name copy', () => {
  it('names the only motion child as its container', () => {
    const parent = device({
      id: 201,
      name: 'Porch motion sensor',
      type: 'container',
      stableId: 'p',
      parentDeviceId: null,
    })
    const motion = device({
      id: 202,
      name: 'Motion',
      type: 'sensor',
      role: 'motion-sensor',
      stableId: 'm',
      parentDeviceId: 201,
    })
    expect(
      formatDeviceName(motion, 'compact', { parent, siblings: [motion] }, NOUNS),
    ).toBe('Porch motion sensor')
  })

  it('does not lend the name of a device that is no longer a container, whatever pick it still carries', () => {
    const pump = device({
      id: 301,
      name: 'Heat pump',
      type: 'heat-pump',
      stableId: 'hp',
      parentDeviceId: null,
      primaryChildEntityId: 'c1',
    })
    const circuit = device({
      id: 302,
      name: 'Circuit 1',
      type: 'climate',
      stableId: 'c1',
      parentDeviceId: 301,
      userNamed: true,
    })
    expect(
      formatDeviceName(circuit, 'compact', { parent: pump, siblings: [circuit] }, NOUNS),
    ).toBe('Heat pump · Circuit 1')
  })

  it('keeps a siren under a camera as camera · noun', () => {
    const camera = device({
      id: 101,
      name: 'Porch camera',
      type: 'camera',
      stableId: 'c',
      parentDeviceId: null,
    })
    const siren = device({
      id: 585,
      name: 'Porch camera Siren',
      type: 'siren',
      stableId: 's',
      parentDeviceId: 101,
    })
    expect(formatDeviceName(siren, 'compact', { parent: camera, siblings: [siren] }, NOUNS)).toBe(
      'Porch camera · Sirena',
    )
  })
})
