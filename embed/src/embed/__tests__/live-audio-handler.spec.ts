import { afterEach, describe, expect, it, vi } from 'vitest'
import { isNotificationExtensionHost, LIVE_AUDIO_HANDLER, postLiveAudioToggle } from '../host-bridge'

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

describe('isNotificationExtensionHost', () => {
  it('is true only where the extension handler exists', () => {
    expect(isNotificationExtensionHost()).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: {} })
    expect(isNotificationExtensionHost()).toBe(false)
    Reflect.set(window, 'webkit', { messageHandlers: { [LIVE_AUDIO_HANDLER]: { postMessage: vi.fn() } } })
    expect(isNotificationExtensionHost()).toBe(true)
  })
})
