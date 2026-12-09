import { describe, expect, it } from 'vitest'

import { parseDeviceSettings } from '../device-settings-store.js'

describe('parseDeviceSettings', () => {
  it('keeps the stored fields and ignores a segment an older build wrote', () => {
    expect(parseDeviceSettings(JSON.stringify({ debugMode: true, settingsSegment: 'advanced' }))).toEqual({
      debugMode: true,
      overlaySize: 'medium',
    })
  })
})
