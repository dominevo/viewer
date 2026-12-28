import { describe, expect, it } from 'vitest'

import { parseDeviceSettings } from '../device-settings-store.js'

describe('parseDeviceSettings', () => {
  it('keeps the stored fields and ignores a segment an older build wrote', () => {
    expect(parseDeviceSettings(JSON.stringify({ debugMode: true, settingsSegment: 'advanced' }))).toEqual({
      debugMode: true,
      overlaySize: 'medium',
      updatesTrackOverride: null,
      readyLiveView: false,
      liveProtocol: 'webrtc',
      cameraProof: false,
    })
  })

  it('has the ready live view off, unless it was turned on', () => {
    expect(parseDeviceSettings(null).readyLiveView).toBe(false)
    expect(parseDeviceSettings(JSON.stringify({ readyLiveView: 'yes' })).readyLiveView).toBe(false)
    expect(parseDeviceSettings(JSON.stringify({ readyLiveView: true })).readyLiveView).toBe(true)
    expect(parseDeviceSettings(null).cameraProof).toBe(false)
    expect(parseDeviceSettings(JSON.stringify({ cameraProof: true })).cameraProof).toBe(true)
  })

  it('starts on WebRTC, until the other live protocol is chosen', () => {
    expect(parseDeviceSettings(null).liveProtocol).toBe('webrtc')
    expect(parseDeviceSettings(JSON.stringify({ liveProtocol: 'carrier pigeon' })).liveProtocol).toBe('webrtc')
    expect(parseDeviceSettings(JSON.stringify({ liveProtocol: 'hub' })).liveProtocol).toBe('hub')
  })

  it('keeps a valid track override and drops an unknown one', () => {
    expect(parseDeviceSettings(JSON.stringify({ updatesTrackOverride: 'stable' })).updatesTrackOverride).toBe('stable')
    expect(parseDeviceSettings(JSON.stringify({ updatesTrackOverride: 'nightly' })).updatesTrackOverride).toBeNull()
  })
})
