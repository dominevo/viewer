/**
 * planning#1771: the page's sound type through the real wiring: who the page runs
 * in, the video's own presentation events, the app's picture-in-picture script
 * and the talk of our own media connection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { pageSound, resetPageSoundForTest, useHeardSound } from '../page-sound'
import { usePageTalk, type PageTalk } from '../../live-media/use-page-talk'
import { PIP_REQUEST_SCRIPT } from '../../../../src/lib/pip-request'

vi.mock('../use-exclusive-intercom', () => ({
  useExclusiveIntercom: () => ({
    activeMicId: null,
    micState: 'idle',
    toggleMic: () => undefined,
    setActiveMic: () => undefined,
  }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let session: { type: string }
const roots: Root[] = []

function inApp(): void {
  vi.stubGlobal('ReactNativeWebView', { postMessage: () => undefined })
}

beforeEach(() => {
  session = { type: 'auto' }
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: session })
  resetPageSoundForTest(null)
})

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.innerHTML = ''
  resetPageSoundForTest(null)
  Reflect.deleteProperty(navigator, 'audioSession')
  Reflect.deleteProperty(window, '__dominevoPipOpening')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function mount(el: React.ReactElement): Root {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  roots.push(root)
  act(() => root.render(el))
  return root
}

function Tile({ isHeard }: { readonly isHeard: boolean }) {
  useHeardSound(isHeard)
  return createElement('video')
}

function video(): HTMLVideoElement {
  const found = document.querySelector('video')
  if (found === null) throw new Error('no video')
  return found
}

/** The element as WebKit shows it: the mode is there before the event is. */
function present(element: HTMLVideoElement, mode: string): void {
  Object.defineProperty(element, 'webkitPresentationMode', { configurable: true, value: mode })
  act(() => void element.dispatchEvent(new Event('webkitpresentationmodechanged')))
}

const runAppScript = (): void => act(() => void new Function(PIP_REQUEST_SCRIPT)())

describe('who the page runs in', () => {
  it('in the app web view a muted camera states the mixing type', () => {
    inApp()
    mount(createElement(Tile, { isHeard: false }))
    expect(session.type).toBe('ambient')
  })

  it('in a browser or an iframe of the web viewer nothing is stated', () => {
    mount(createElement(Tile, { isHeard: false }))
    act(() => pageSound().talk(true))
    present(video(), 'picture-in-picture')
    expect(session.type).toBe('auto')
  })
})

describe('the screen', () => {
  beforeEach(inApp)

  it('a camera with its sound on keeps its type when the page is hidden', () => {
    mount(createElement(Tile, { isHeard: true }))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    expect(session.type).toBe('auto')
  })

  it('a muted picture in picture is auto until the window closes', () => {
    mount(createElement(Tile, { isHeard: false }))
    present(video(), 'picture-in-picture')
    expect(session.type).toBe('auto')
    present(video(), 'inline')
    expect(session.type).toBe('ambient')
  })

  it('the standard events are heard too', () => {
    mount(createElement(Tile, { isHeard: false }))
    let shown: Element | null = video()
    Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => shown })
    act(() => void video().dispatchEvent(new Event('enterpictureinpicture')))
    expect(session.type).toBe('auto')
    shown = null
    act(() => void video().dispatchEvent(new Event('leavepictureinpicture')))
    expect(session.type).toBe('ambient')
    Reflect.deleteProperty(document, 'pictureInPictureElement')
  })

  it('a view that leaves with its window open gives the type back, though no event says so', () => {
    const root = mount(createElement(Tile, { isHeard: false }))
    present(video(), 'picture-in-picture')
    act(() => root.render(createElement('div')))
    expect(session.type).toBe('ambient')
  })
})

describe('picture in picture asked by the app', () => {
  beforeEach(inApp)

  function webkitVideo(): { readonly element: HTMLVideoElement; readonly typeAtAsk: () => string } {
    mount(createElement(Tile, { isHeard: false }))
    const element = video()
    let typeAtAsk = ''
    Object.defineProperty(element, 'webkitSetPresentationMode', {
      configurable: true,
      value: () => {
        typeAtAsk = session.type
      },
    })
    return { element, typeAtAsk: () => typeAtAsk }
  }

  it('states the type before the window is asked for, and keeps it while it is up', () => {
    const { element, typeAtAsk } = webkitVideo()
    runAppScript()
    expect(typeAtAsk()).toBe('auto')
    present(element, 'picture-in-picture')
    expect(session.type).toBe('auto')
    present(element, 'inline')
    expect(session.type).toBe('ambient')
  })

  it('gives it back when the platform never answers', () => {
    vi.useFakeTimers()
    webkitVideo()
    runAppScript()
    act(() => void vi.advanceTimersByTime(5_000))
    expect(session.type).toBe('ambient')
  })

  it('gives it back when the request is refused', async () => {
    mount(createElement(Tile, { isHeard: false }))
    let typeAtAsk = ''
    Object.defineProperty(video(), 'requestPictureInPicture', {
      configurable: true,
      value: () => {
        typeAtAsk = session.type
        return Promise.reject(new Error('refused'))
      },
    })
    runAppScript()
    await act(async () => {
      await Promise.resolve()
    })
    expect(typeAtAsk).toBe('auto')
    expect(session.type).toBe('ambient')
  })
})

describe('talk over our own media connection', () => {
  beforeEach(inApp)

  it('has its type before the microphone is asked for, and gives it back when the talk is over', () => {
    let talk: PageTalk | null = null
    function Page() {
      talk = usePageTalk({ hubUrl: 'https://hub.test', token: 't', isOnMedia: true, features: () => null })
      useHeardSound(false)
      return null
    }
    mount(createElement(Page))
    const page = (): PageTalk => {
      if (talk === null) throw new Error('not mounted')
      return talk
    }
    let typeAtStart = ''
    page().plane.talks.hold(5, {
      start: () => {
        typeAtStart = session.type
        page().plane.talks.news(5, { state: 'starting', obstacle: null })
      },
      stop: () => undefined,
    })
    act(() => page().setActiveMic(5))
    expect(typeAtStart).toBe('play-and-record')
    expect(session.type).toBe('play-and-record')
    act(() => page().setActiveMic(null))
    expect(session.type).toBe('ambient')
  })
})
