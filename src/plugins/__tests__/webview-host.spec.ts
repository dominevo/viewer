import { describe, expect, it, vi } from 'vitest'

import { webviewFor } from '../webview-host.js'

describe('webviewFor', () => {
  it('throws a named error on web and never loads the package', () => {
    const load = vi.fn(() => ({}))
    expect(() => webviewFor('web', load)).toThrow('react-native-webview has no web build')
    expect(load).not.toHaveBeenCalled()
  })

  it('returns the loaded module on ios and android', () => {
    const mod = { WebView: 1 }
    expect(webviewFor('ios', () => mod)).toBe(mod)
    expect(webviewFor('android', () => mod)).toBe(mod)
  })
})
