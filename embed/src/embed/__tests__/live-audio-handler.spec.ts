import { afterEach, describe, expect, it, vi } from 'vitest'
import { isNotificationExtensionHost, LIVE_AUDIO_HANDLER, LIVE_TALK_HANDLER, postLiveAudioToggle, postLiveTalk } from '../host-bridge'

afterEach(() => {
  Reflect.deleteProperty(window, 'webkit')
})

describe('postLiveAudioToggle', () => {
  it('posts the requested state to the notification extension handler', () => {
    const postMessage = vi.fn()
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_AUDIO_HANDLER]: { postMessage } } })
    expect(postLiveAudioToggle(7, false)).toBe(true)
    expect(postMessage).toHaveBeenCalledWith({ deviceId: 7, muted: false })
  })

  it('does nothing where the handler does not exist (web, Android, the app WebView)', () => {
    expect(postLiveAudioToggle(7, false)).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: {} })
    expect(postLiveAudioToggle(7, false)).toBe(false)
  })
})

describe('postLiveTalk', () => {
  it('posts the talk state to its own handler, never to the audio one', () => {
    const talk = vi.fn()
    const audio = vi.fn()
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_TALK_HANDLER]: { postMessage: talk }, [LIVE_AUDIO_HANDLER]: { postMessage: audio } } })
    expect(postLiveTalk(7, true)).toBe(true)
    expect(talk).toHaveBeenCalledWith({ deviceId: 7, talking: true })
    expect(audio).not.toHaveBeenCalled()
  })

  it('does nothing where the handler does not exist', () => {
    expect(postLiveTalk(7, true)).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_AUDIO_HANDLER]: { postMessage: vi.fn() } } })
    expect(postLiveTalk(7, true)).toBe(false)
  })
})

describe('isNotificationExtensionHost', () => {
  it('is true only where the extension handler exists', () => {
    expect(isNotificationExtensionHost()).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: {} })
    expect(isNotificationExtensionHost()).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_AUDIO_HANDLER]: { postMessage: vi.fn() } } })
    expect(isNotificationExtensionHost()).toBe(true)
  })
})
