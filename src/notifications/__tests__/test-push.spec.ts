import { describe, expect, it } from 'vitest'
import {
  REASON_FALLBACK_KEY,
  mediaLines,
  mediaReasonKey,
  sendableKinds,
  statusKey,
  testPushInput,
  testPushReady,
  toggleKind,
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
  it('toggles a kind on and off, live included', () => {
    expect(toggleKind([], 'gif')).toEqual(['gif'])
    expect(toggleKind(['gif'], 'gif')).toEqual([])
    expect(toggleKind(['gif'], 'live')).toEqual(['gif', 'live'])
  })
  it('needs a camera only when a kind is asked', () => {
    expect(testPushReady({ kinds: [], cameraDeviceId: null })).toBe(true)
    expect(testPushReady({ kinds: ['image'], cameraDeviceId: null })).toBe(false)
    expect(testPushReady({ kinds: ['image'], cameraDeviceId: 3 })).toBe(true)
  })
})

describe('mediaReasonKey', () => {
  const reasons = [
    'camera-not-found',
    'not-a-camera',
    'no-access',
    'no-snapshot',
    'no-clip-ring',
    'clip-empty',
    'render-failed',
    'no-public-url',
    'not-supported',
    'producer-unavailable',
    'trimmed',
  ]
  it('gives every known reason its own text', () => {
    const keys = reasons.map(mediaReasonKey)
    expect(keys).not.toContain(REASON_FALLBACK_KEY)
    expect(new Set(keys).size).toBe(reasons.length)
  })
  it('falls back for a reason from a newer hub', () => {
    expect(mediaReasonKey('something-new')).toBe(REASON_FALLBACK_KEY)
  })
})

describe('mediaLines', () => {
  it('is empty for a hub without a media field', () => {
    expect(mediaLines(undefined)).toEqual([])
  })
  it('gives one line per kind', () => {
    expect(
      mediaLines([
        { kind: 'image', status: 'attached' },
        { kind: 'gif', status: 'refused', reason: 'no-clip-ring' },
      ]),
    ).toEqual([
      { kind: 'image', attached: true, reasonKey: null },
      { kind: 'gif', attached: false, reasonKey: mediaReasonKey('no-clip-ring') },
    ])
  })
})

describe('statusKey', () => {
  it('maps the hub statuses and falls back to failed', () => {
    expect(statusKey('sent')).toBe('v2.testPush.status.sent')
    expect(statusKey('weird')).toBe('v2.testPush.status.failed')
  })
})
