import { describe, expect, it } from 'vitest'

import { parseDeviceSettings } from '../device-settings-store.js'

describe('parseDeviceSettings', () => {
  it('keeps the stored fields and ignores a segment an older build wrote', () => {
    expect(parseDeviceSettings(JSON.stringify({ debugMode: true, settingsSegment: 'advanced' }))).toEqual({
      debugMode: true,
      overlaySize: 'medium',
      updatesTrackOverride: null,
    })
  })

  it('keeps a valid track override and drops an unknown one', () => {
    expect(parseDeviceSettings(JSON.stringify({ updatesTrackOverride: 'stable' })).updatesTrackOverride).toBe('stable')
    expect(parseDeviceSettings(JSON.stringify({ updatesTrackOverride: 'nightly' })).updatesTrackOverride).toBeNull()
  })
})
