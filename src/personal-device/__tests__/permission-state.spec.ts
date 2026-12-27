import { describe, expect, it } from 'vitest'
import {
  canReadLocation,
  canReadLocationInBackground,
  mapLocationPermission,
  permissionNotice,
  snapshotFromResponses,
  type LocationPermissionSnapshot,
} from '../permission-state.js'

const granted: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: false, approximate: false, servicesEnabled: true }

describe('mapLocationPermission', () => {
  it('maps every state', () => {
    expect(mapLocationPermission(null)).toBe('unsupported')
    expect(mapLocationPermission({ ...granted, granted: false, asked: false })).toBe('undetermined')
    expect(mapLocationPermission({ ...granted, granted: false })).toBe('refused')
    expect(mapLocationPermission({ ...granted, granted: false, asked: false, canAskAgain: false })).toBe('refused')
    expect(mapLocationPermission({ ...granted, servicesEnabled: false })).toBe('services-off')
    expect(mapLocationPermission({ ...granted, approximate: true })).toBe('approximate')
    expect(mapLocationPermission(granted)).toBe('while-using')
    expect(mapLocationPermission({ ...granted, background: true })).toBe('always')
  })

  it('explains every limiting state and says where to fix it', () => {
    expect(permissionNotice('refused', false)?.action).toBe('open-settings')
    expect(permissionNotice('refused', true)?.action).toBe('request')
    expect(permissionNotice('undetermined', true)?.action).toBe('request')
    for (const s of ['approximate', 'services-off'] as const) {
      expect(permissionNotice(s, true)?.action).toBe('open-settings')
    }
    expect(permissionNotice('always', true)).toBeNull()
  })

  it('"While using" keeps nothing from being read: no explanation', () => {
    expect(permissionNotice('while-using', true)).toBeNull()
  })

  it('services off for the whole phone is not a refusal, although iOS answers "denied" then', () => {
    expect(mapLocationPermission({ ...granted, granted: false, servicesEnabled: false })).toBe('services-off')
    expect(mapLocationPermission({ ...granted, granted: false, asked: false, servicesEnabled: false })).toBe('undetermined')
  })

  it('reads location only when granted; the background only with Always', () => {
    expect(canReadLocation('refused')).toBe(false)
    expect(canReadLocation('approximate')).toBe(true)
    expect(canReadLocationInBackground({ ...granted, background: true })).toBe(true)
    expect(canReadLocationInBackground(granted)).toBe(false)
    expect(canReadLocationInBackground(null)).toBe(false)
  })
})

describe('snapshotFromResponses', () => {
  const fg = { status: 'granted', granted: true, canAskAgain: true }
  it('reads iOS scope and accuracy', () => {
    expect(snapshotFromResponses({ ...fg, ios: { scope: 'always', accuracy: 'full' } }, null, true).background).toBe(true)
    expect(snapshotFromResponses({ ...fg, ios: { scope: 'whenInUse', accuracy: 'reduced' } }, null, true)).toMatchObject({ background: false, approximate: true })
  })
  it('reads the Android coarse grant and the separate background grant', () => {
    const bg = { status: 'granted', granted: true, canAskAgain: true }
    expect(snapshotFromResponses({ ...fg, android: { accuracy: 'coarse' } }, bg, true)).toMatchObject({ approximate: true, background: true })
  })
  it('an unasked permission is not "asked"', () => {
    expect(snapshotFromResponses({ status: 'undetermined', granted: false, canAskAgain: true }, null, true).asked).toBe(false)
  })
})
