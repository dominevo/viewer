/**
 * planning#1368 — the host's half of the waiting page, fed into the page's own schemas: two bundles, one wire shape.
 */
import { describe, expect, it, vi } from 'vitest'
import { parsePlayerPageConfig, parseTakeCamera, requestOf } from '../../../embed/src/embed/player-config.js'
import { buildPlayerEmbedConfig } from '../../live/embed-player-config.js'
import {
  coercePageCameraReport,
  pageCameraScript,
  parsePageCameraReport,
  WAITING_PAGE_CONFIG,
  type PageCameraCommand,
  type TakeCamera,
} from '../page-camera.js'

const value: TakeCamera = {
  request: 'r"1',
  config: buildPlayerEmbedConfig({
    serverUrl: 'https://hub.test',
    token: 'token',
    deviceId: 7,
    target: { kind: 'profile', profile: 'high' },
    muted: false,
    stats: true,
    snapshot: 'data:image/jpeg;base64,QQ==',
    initialSeekMs: 1_700_000_000_000,
  }),
  box: { w: 390, h: 219 },
}

/** Run the injected script against a page. */
function inject(command: PageCameraCommand, page: object | undefined): unknown {
  return new Function('window', `return ${pageCameraScript(command)}`)({ __dominevoEmbedPage: page })
}

describe('what the host sends is what the page reads', () => {
  it('the whole configuration of a camera arrives', () => {
    const takeCamera = vi.fn()
    inject({ kind: 'takeCamera', value }, { takeCamera })
    expect(parseTakeCamera(takeCamera.mock.calls[0]?.[0])).toEqual({ ok: true, config: value })
  })

  it('the give-back names its request', () => {
    const giveBackCamera = vi.fn()
    inject({ kind: 'giveBackCamera', value: { request: 'r2' } }, { giveBackCamera })
    expect(requestOf(giveBackCamera.mock.calls[0]?.[0])).toBe('r2')
  })

  it('the waiting configuration is one, and a camera is still a camera', () => {
    expect(parsePlayerPageConfig(WAITING_PAGE_CONFIG)).toEqual({ ok: true, config: { waiting: true } })
    expect(parsePlayerPageConfig(value.config)).toEqual({ ok: true, config: value.config })
    expect(parsePlayerPageConfig({}).ok).toBe(false)
  })
})

it.each([undefined, {}, { setDevice: () => undefined }])('an older page (%j) is not disturbed', (page) => {
  expect(() => inject({ kind: 'takeCamera', value }, page)).not.toThrow()
})

describe('the answer', () => {
  const report = { type: 'pageCamera', request: 'r1', deviceId: 7, caps: ['waiting'] }

  it('reads in both transports', () => {
    expect(coercePageCameraReport(report)).toEqual(report)
    expect(parsePageCameraReport(JSON.stringify(report))).toEqual(report)
    expect(coercePageCameraReport({ ...report, deviceId: null, refused: 'why' })).toEqual({ ...report, deviceId: null, refused: 'why' })
  })

  it.each([
    [null],
    ['pageCamera'],
    [{ type: 'state', state: 'playing' }],
    [{ ...report, request: 1 }],
    [{ ...report, deviceId: '7' }],
    [{ type: 'pageCamera' }],
  ])('is nothing else: %j', (data) => {
    expect(coercePageCameraReport(data)).toBeNull()
  })

  it('a broken string is no answer', () => {
    expect(parsePageCameraReport('{"pageCamera"')).toBeNull()
  })
})
