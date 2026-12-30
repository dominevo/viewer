/**
 * @vitest-environment jsdom
 *
 * planning#1368: which picture is recorded. The element's own stream ends when its source is replaced, which the media
 * player does for another quality and after a gap; a canvas goes on. With WebRTC nothing changes.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openDecodedCaptureStream } from '../live-capture.js'

class FakeStream {
  constructor(readonly from: string) {}
  getVideoTracks(): readonly object[] {
    return [{ stop: () => undefined }]
  }
}
const drawn = vi.fn()

beforeEach(() => {
  vi.stubGlobal('MediaStream', FakeStream)
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(Object.create(null, { drawImage: { value: drawn } }))
  Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
    configurable: true,
    value: () => new FakeStream('canvas'),
  })
})
afterEach(() => {
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function video(srcObject: object | null, own: boolean): HTMLVideoElement {
  const element = document.createElement('video')
  Object.defineProperties(element, {
    videoWidth: { value: 640 },
    videoHeight: { value: 360 },
    srcObject: { value: srcObject },
    ...(own ? { captureStream: { value: () => new FakeStream('element') } } : {}),
  })
  return element
}

it('is the element for WebRTC, where the browser can', () => {
  expect(openDecodedCaptureStream(video(new FakeStream('peer'), true))).toMatchObject({ from: 'element' })
  expect(openDecodedCaptureStream(video(new FakeStream('peer'), false))).toMatchObject({ from: 'canvas' })
})

it('is a canvas for the media player, also where the browser could give the element', () => {
  expect(openDecodedCaptureStream(video(null, true))).toMatchObject({ from: 'canvas' })
  expect(drawn).toHaveBeenCalled()
})
