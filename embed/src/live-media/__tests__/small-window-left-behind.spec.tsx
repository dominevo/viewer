/**
 * planning#1368: a player that leaves the page while its small window is open over a hidden tab. The browser tells the
 * element, which is no longer in the page, so nothing reaches the document: the page has to look again by itself.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { pageSound, resetPageSoundForTest } from '../../embed/page-sound'
import { MediaPicture } from '../MediaPicture'
import { createMediaTimeline } from '../media-timeline'
import { createPageMedia } from '../page-media'
import { MediaTalks } from '../media-talks'
import { createTalkSessionRequest } from '../talk-session-request'
import type { LiveTransportControls } from '../use-live-transport'

const nothing = (): void => undefined
const controls: LiveTransportControls = {
  isMedia: () => true,
  holdSession: nothing,
  setMuted: nothing,
  left: nothing,
}

const timeline = createMediaTimeline({
  startMs: null,
  hears: {
    state: nothing,
    shows: nothing,
    position: nothing,
    scrubDrawn: nothing,
    stepRefused: nothing,
    note: nothing,
    notDone: nothing,
  },
})

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(nothing)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  // jsdom counts no frames.
  Object.defineProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality', {
    configurable: true,
    value: () => ({ totalVideoFrames: 0, droppedVideoFrames: 0 }),
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'pictureInPictureElement')
  Reflect.deleteProperty(HTMLVideoElement.prototype, 'getVideoPlaybackQuality')
})

const talk = {
  talks: new MediaTalks(nothing),
  options: { askForSession: createTalkSessionRequest({ hubUrl: 'https://hub.test', token: () => 't', features: () => null }) },
}

function onPage() {
  const media = createPageMedia(nothing)
  const link = media.linkTo('https://hub.test', false)
  const hidden = vi.spyOn(link, 'hidden')
  const page = render(
    <MediaPicture
      link={link}
      hubUrl="https://hub.test"
      media={media}
      controls={controls}
      timeline={timeline}
      talk={talk}
      deviceId={7}
      target={{ kind: 'adaptive' }}
      token="t"
      reconnectSignal={0}
      isAsked
      isMuted
      onVideoElement={nothing}
      onSession={nothing}
      onState={nothing}
      onServed={nothing}
      onClimb={nothing}
      onTrouble={nothing}
      onSoundNote={nothing}
      onSoundLine={nothing}
      onSample={nothing}
    />,
  )
  return { media, hidden, page, video: page.container.querySelector('video') }
}

it('lets go of the connection when the player goes with its small window', () => {
  const { media, hidden, page, video } = onPage()
  // The browser may still name the element for a moment after it left the page.
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => video })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(hidden.mock.calls).toEqual([[true]])
  page.unmount()
  expect(hidden.mock.calls).toEqual([[true], [false]])
  media.close()
})

it('keeps it when the player goes from a page that is looked at', () => {
  const { media, hidden, page } = onPage()
  page.unmount()
  expect(hidden).not.toHaveBeenCalled()
  media.close()
})

it('the page sound type is given back with the player, though nothing reaches the document (planning#1771)', () => {
  const session = { type: 'auto' }
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session })
  vi.stubGlobal('ReactNativeWebView', { postMessage: nothing })
  resetPageSoundForTest(null)
  const { page } = onPage()
  const video = document.querySelector('video')
  if (video === null) throw new Error('no video')
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => video })
  pageSound().presented()
  expect(session.type).toBe('auto')
  page.unmount()
  expect(session.type).toBe('ambient')
  resetPageSoundForTest(null)
  Reflect.deleteProperty(navigator, 'audioSession')
  vi.unstubAllGlobals()
})
