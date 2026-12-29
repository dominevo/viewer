/** The page's report is read against closed lists: nothing else crosses (planning#1652). */
import { describe, expect, it } from 'vitest'

import { coerceLiveOpenReport, icePathOf, liveProfileOf, parseLiveOpenReport } from '../live-open-report.js'

const drawn = { type: 'liveOpen', step: 'drawn', deviceId: 7, pageMs: 12.5, signal: 'frame', served: 'low' }

describe('parseLiveOpenReport', () => {
  it('reads each step', () => {
    expect(parseLiveOpenReport(JSON.stringify(drawn))).toEqual(drawn)
    const ready = { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 1 }
    expect(parseLiveOpenReport(JSON.stringify(ready))).toEqual(ready)
    const ice = { local: 'host', remote: 'prflx', protocol: 'tcp' }
    const path = { type: 'liveOpen', step: 'path', deviceId: 7, pageMs: 1, ice }
    expect(parseLiveOpenReport(JSON.stringify(path))).toEqual(path)
  })

  it('reads what carries the picture and how it came, a word at a time', () => {
    const moved = { type: 'liveOpen', step: 'transport', deviceId: 7, pageMs: 1, transport: 'webrtc', fallback: 'sound' }
    expect(coerceLiveOpenReport(moved)).toEqual(moved)
    const automatic = { ...moved, fallback: 'automatic-quality' }
    expect(coerceLiveOpenReport(automatic)).toEqual(automatic)
    expect(coerceLiveOpenReport({ ...moved, fallback: 'wss://hub.test?ticket=abc' })).toEqual({ ...moved, fallback: null })
    // What went wrong is no reason to be on WebRTC.
    expect(coerceLiveOpenReport({ ...moved, fallback: 'no-picture' })).toEqual({ ...moved, fallback: null })
    expect(coerceLiveOpenReport({ ...moved, transport: 'pigeon' })).toBeNull()
    const trouble = { type: 'liveOpen', step: 'trouble', deviceId: 7, pageMs: 1, failure: 'frozen' }
    expect(coerceLiveOpenReport(trouble)).toEqual(trouble)
    expect(coerceLiveOpenReport({ ...trouble, failure: 'sound' })).toBeNull()
    const how = {
      codec: 'h264',
      codecPath: 'converted',
      reduced: 'conversion-starting',
      carrier: 'websocket',
      warmConnection: false,
      attach: 'next-keyframe',
      waitedFor: 'waking',
      mediaSource: 'plain',
      channelOfferMs: 4,
      channelAnswerMs: 90,
      channelOpenMs: 140,
    }
    expect(coerceLiveOpenReport({ ...drawn, how })).toEqual({ ...drawn, how })
    expect(coerceLiveOpenReport({ ...drawn, how: { ...how, codec: '10.0.0.1', ticket: 'abc' } })).toEqual({
      ...drawn,
      how: { ...how, codec: null },
    })
    expect(coerceLiveOpenReport({ ...drawn, how: { ...how, carrier: 'datachannel', channelOpenMs: '192.0.2.1' } })).toEqual({
      ...drawn,
      how: { ...how, carrier: 'datachannel', channelOpenMs: null },
    })
  })

  it('leaves every other message of the page alone', () => {
    expect(parseLiveOpenReport('{"type":"state","state":"playing","deviceId":7}')).toBeNull()
    expect(parseLiveOpenReport('{"type":"log","message":"\\"liveOpen\\""}')).toBeNull()
    expect(parseLiveOpenReport('"liveOpen" not json')).toBeNull()
  })

  it.each([
    ['an unknown step', { ...drawn, step: 'guess' }],
    ['no device', { ...drawn, deviceId: undefined }],
    ['a time that is no number', { ...drawn, pageMs: '12' }],
    ['a time that is not finite', { ...drawn, pageMs: Number.NaN }],
    ['a picture with no known signal', { ...drawn, signal: 'trust me' }],
    ['nothing', null],
  ])('refuses %s', (_name, message) => {
    expect(coerceLiveOpenReport(message)).toBeNull()
  })

  it('lets no address, URL or extra field through', () => {
    const hostile = {
      type: 'liveOpen',
      step: 'path',
      deviceId: 7,
      pageMs: 1,
      url: 'http://hub.test/?token=abc',
      ice: { local: '203.0.113.9', remote: 'http://hub.test', protocol: 'abc', address: '203.0.113.9' },
    }
    expect(coerceLiveOpenReport(hostile)).toEqual({
      type: 'liveOpen',
      step: 'path',
      deviceId: 7,
      pageMs: 1,
      ice: { local: null, remote: null, protocol: null },
    })
    expect(coerceLiveOpenReport({ ...drawn, served: 'rtsp://cam.test' })).toMatchObject({ served: null })
  })
})

it('an unknown value is null, not a guess', () => {
  expect(icePathOf('unknown', undefined, 'udp')).toEqual({ local: null, remote: null, protocol: 'udp' })
  expect(liveProfileOf('auto')).toBeNull()
})
