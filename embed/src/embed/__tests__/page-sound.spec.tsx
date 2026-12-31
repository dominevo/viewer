/**
 * planning#1771: opening a muted camera must not stop the phone's music. One
 * owner states the page's sound type (W3C Audio Session).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPageSound, resetPageSoundForTest, useElementSound, useHeardSound } from '../page-sound'
import { armHighlightSoundUnlock, resetHighlightSoundForTest, type ToneContext } from '../highlight-sound'
import { usePageTalk, type PageTalk } from '../../live-media/use-page-talk'

const mic = vi.hoisted(() => ({ typeAtCapture: '' as string, session: { type: 'auto' }, fails: false }))

vi.mock('../use-exclusive-intercom', () => ({
  useExclusiveIntercom: () => {
    const [activeMicId, setId] = useState<number | null>(null)
    return {
      activeMicId,
      micState: activeMicId === null ? 'idle' : 'talking',
      toggleMic: () => undefined,
      setActiveMic: (id: number | null) => {
        if (id !== null) mic.typeAtCapture = mic.session.type
        if (!mic.fails) setId(id)
      },
    }
  },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const view = { isHidden: false, isInPip: false }
let owner: ReturnType<typeof createPageSound>

beforeEach(() => {
  mic.session = { type: 'auto' }
  mic.fails = false
  view.isHidden = false
  view.isInPip = false
  owner = createPageSound({
    session: mic.session,
    isHidden: () => view.isHidden,
    isInPictureInPicture: () => view.isInPip,
  })
  resetPageSoundForTest(owner)
})

afterEach(() => {
  resetPageSoundForTest(null)
  resetHighlightSoundForTest(null)
})

function mount(el: React.ReactElement) {
  const host = document.createElement('div')
  const root = createRoot(host)
  act(() => root.render(el))
  return {
    host,
    render: (next: React.ReactElement) => act(() => root.render(next)),
    unmount: () => act(() => root.unmount()),
  }
}

function Tile({ isHeard }: { readonly isHeard: boolean }) {
  useHeardSound(isHeard)
  return null
}
const wall = (a: boolean, b: boolean) =>
  createElement('div', null, createElement(Tile, { isHeard: a }), createElement(Tile, { isHeard: b }))

describe('the page sound type', () => {
  it('a muted opening states a type that mixes with other apps', () => {
    mount(createElement(Tile, { isHeard: false }))
    expect(mic.session.type).toBe('ambient')
  })

  it('unmute gives back the type of today, mute takes it away', () => {
    const m = mount(createElement(Tile, { isHeard: false }))
    m.render(createElement(Tile, { isHeard: true }))
    expect(mic.session.type).toBe('auto')
    m.render(createElement(Tile, { isHeard: false }))
    expect(mic.session.type).toBe('ambient')
  })

  it('with two tiles the type goes back only when the last one is muted', () => {
    const m = mount(wall(true, true))
    m.render(wall(false, true))
    expect(mic.session.type).toBe('auto')
    m.render(wall(false, false))
    expect(mic.session.type).toBe('ambient')
  })

  it('the end of the view gives it back', () => {
    const m = mount(createElement(Tile, { isHeard: true }))
    m.unmount()
    expect(mic.session.type).toBe('ambient')
  })

  it('a hidden page gives it back, unless its picture is in picture in picture', () => {
    mount(createElement(Tile, { isHeard: true }))
    view.isHidden = true
    owner.refresh()
    expect(mic.session.type).toBe('ambient')
    view.isInPip = true
    owner.refresh()
    expect(mic.session.type).toBe('auto')
  })

  it('without the interface nothing is touched', () => {
    const none = createPageSound({ session: null, isHidden: () => false, isInPictureInPicture: () => false })
    expect(() => {
      none.hear()()
      none.talk(true)
    }).not.toThrow()
  })

  it('a media element is heard while it plays unmuted, and no longer', () => {
    function Clip() {
      return createElement('video', { ...useElementSound(), 'data-testid': 'clip' })
    }
    const m = mount(createElement(Clip))
    const video = m.host.querySelector('video')
    if (video === null) throw new Error('no video')
    expect(mic.session.type).toBe('ambient')
    let isPaused = false
    Object.defineProperty(video, 'paused', { get: () => isPaused })
    act(() => void video.dispatchEvent(new Event('playing')))
    expect(mic.session.type).toBe('auto')
    isPaused = true
    act(() => void video.dispatchEvent(new Event('pause')))
    expect(mic.session.type).toBe('ambient')
  })
})

describe('the highlight tone', () => {
  it('the context a touch starts runs under the mixing type', async () => {
    let typeAtResume = ''
    const context: ToneContext = {
      state: 'suspended',
      currentTime: 0,
      destination: document.createElement('div') as unknown as AudioNode,
      resume: async () => {
        typeAtResume = mic.session.type
      },
      createOscillator: () => {
        throw new Error('unused')
      },
      createGain: () => {
        throw new Error('unused')
      },
    }
    resetHighlightSoundForTest(context)
    mount(createElement(Tile, { isHeard: false }))
    armHighlightSoundUnlock()
    window.dispatchEvent(new Event('click'))
    expect(typeAtResume).toBe('ambient')
  })
})

describe('talk', () => {
  let talk: PageTalk
  function Page() {
    talk = usePageTalk({ hubUrl: 'http://hub', token: 't', isOnMedia: false, features: () => null })
    useHeardSound(false)
    return null
  }

  it('has its own type before the microphone is asked for, and leaves it afterwards', () => {
    const m = mount(createElement(Page))
    act(() => talk.setActiveMic(5))
    expect(mic.typeAtCapture).toBe('play-and-record')
    expect(mic.session.type).toBe('play-and-record')
    act(() => talk.setActiveMic(null))
    expect(mic.session.type).toBe('ambient')
    m.unmount()
  })

  it('a talk that came to nothing leaves no type behind', () => {
    mount(createElement(Page))
    mic.fails = true
    act(() => talk.setActiveMic(5))
    expect(mic.session.type).toBe('ambient')
  })

  it('a page that ends while talking gives it back', () => {
    const m = mount(createElement(Page))
    act(() => talk.setActiveMic(5))
    m.unmount()
    expect(mic.session.type).toBe('ambient')
  })
})

describe('the pages that play sound claim it', () => {
  const src = (p: string): string => readFileSync(join(__dirname, '../..', p), 'utf8')
  it('player page, grid tile, recording page and track page', () => {
    expect(src('pages/EmbedPlayerPage.tsx')).toContain("useHeardSound(!muted && playerState !== 'error')")
    expect(src('components/GridTilePlayer.tsx')).toContain("useHeardSound(audioActive && !paused && playerState !== 'error')")
    expect(src('pages/EmbedRecordingPage.tsx')).toContain('useElementSound()')
    expect(src('pages/EmbedTrackPage.tsx')).toContain('useElementSound()')
  })
})
