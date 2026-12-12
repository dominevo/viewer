import { describe, expect, it } from 'vitest'
import {
  callRoutePath,
  createRingDedupe,
  isAnsweredCall,
  noteAnsweredCall,
  parseAnsweredRing,
  talkStartDecision,
} from '../answered-ring.js'

describe('answered ring', () => {
  it('parses what native reports', () => {
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: 7 })).toEqual({ callId: 'evt-42', deviceId: 7 })
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: 7, hubId: 'hub-a' })).toEqual({
      callId: 'evt-42',
      deviceId: 7,
      hubId: 'hub-a',
    })
  })

  it('refuses anything that could steer a route', () => {
    expect(parseAnsweredRing(null)).toBeNull()
    expect(parseAnsweredRing({ callId: 'evt-42' })).toBeNull()
    expect(parseAnsweredRing({ callId: 'a/../b', deviceId: 7 })).toBeNull()
    expect(parseAnsweredRing({ callId: 'a?hub=x', deviceId: 7 })).toBeNull()
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: '7' })).toBeNull()
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: 0 })).toBeNull()
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: 1.5 })).toBeNull()
    expect(parseAnsweredRing({ callId: 'evt-42', deviceId: 7, hubId: 'https://x/y' })).toBeNull()
  })

  it('opens the call screen of the camera and nothing else', () => {
    expect(callRoutePath({ callId: 'evt:42', deviceId: 7 })).toBe('/call/7?callId=evt%3A42')
  })

  it('opens one screen for an answer reported twice', () => {
    const isNew = createRingDedupe()
    expect(isNew({ callId: 'a', deviceId: 1 })).toBe(true)
    expect(isNew({ callId: 'a', deviceId: 1 })).toBe(false)
    expect(isNew({ callId: 'b', deviceId: 1 })).toBe(true)
  })

  it('starts talking only once the call audio is ready', () => {
    expect(talkStartDecision({ answered: true, hasTwoWayAudio: false, audioActive: true, waitedOut: true })).toBe('no-two-way-audio')
    expect(talkStartDecision({ answered: true, hasTwoWayAudio: true, audioActive: false, waitedOut: false })).toBe('wait-audio')
    expect(talkStartDecision({ answered: true, hasTwoWayAudio: true, audioActive: true, waitedOut: false })).toBe('start')
    expect(talkStartDecision({ answered: true, hasTwoWayAudio: true, audioActive: false, waitedOut: true })).toBe('start')
  })

  it('never opens the microphone for a call route reached by a link', () => {
    expect(isAnsweredCall('evt-link')).toBe(false)
    expect(isAnsweredCall(undefined)).toBe(false)
    expect(talkStartDecision({ answered: false, hasTwoWayAudio: true, audioActive: true, waitedOut: true })).toBe(
      'not-answered',
    )
    noteAnsweredCall('evt-answered')
    expect(isAnsweredCall('evt-answered')).toBe(true)
    expect(isAnsweredCall('evt-link')).toBe(false)
  })
})
