import { describe, expect, it } from 'vitest'
import {
  sendableKinds,
  statusKey,
  testPushInput,
  testPushReady,
} from '../test-push.js'

describe('testPushInput', () => {
  it('carries neither field when no kind is picked (today\'s plain push)', () => {
    expect(testPushInput(7, 'inst', { kinds: [], cameraDeviceId: 12 })).toEqual({ deviceId: 7, installationId: 'inst' })
  })
  it('sends the picked kinds in a fixed order with the camera', () => {
    expect(testPushInput(7, 'inst', { kinds: ['video', 'image'], cameraDeviceId: 12 })).toEqual({
      deviceId: 7,
      installationId: 'inst',
      mediaKinds: ['image', 'video'],
      cameraDeviceId: 12,
    })
  })
  it('sends live like any other kind', () => {
    expect(testPushInput(7, 'inst', { kinds: ['live'], cameraDeviceId: 12 })).toEqual({
      deviceId: 7,
      installationId: 'inst',
      mediaKinds: ['live'],
      cameraDeviceId: 12,
    })
    expect(sendableKinds(['live', 'gif'])).toEqual(['gif', 'live'])
  })
  it('omits the camera when none is picked', () => {
    expect(testPushInput(7, 'inst', { kinds: ['gif'], cameraDeviceId: null })).not.toHaveProperty('cameraDeviceId')
  })
})

describe('draft', () => {
  it('needs a camera only when a kind is asked', () => {
    expect(testPushReady({ kinds: [], cameraDeviceId: null })).toBe(true)
    expect(testPushReady({ kinds: ['image'], cameraDeviceId: null })).toBe(false)
    expect(testPushReady({ kinds: ['image'], cameraDeviceId: 3 })).toBe(true)
  })
})

describe('statusKey', () => {
  it('maps the hub statuses and falls back to failed', () => {
    expect(statusKey('sent')).toBe('v2.testPush.status.sent')
    expect(statusKey('weird')).toBe('v2.testPush.status.failed')
  })
})
