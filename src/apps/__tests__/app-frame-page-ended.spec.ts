/**
 * @vitest-environment jsdom
 *
 * The native frame says that its page ended, on both platforms' words for it (planning#1775).
 */
import { cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'

const env = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  return {
    WebView: react.forwardRef((props: Record<string, unknown>, _ref) => {
      env.props = props
      return null
    }),
  }
})

import { AppFrame } from '../AppFrame.js'

afterEach(cleanup)

describe('AppFrame', () => {
  it.each(['onContentProcessDidTerminate', 'onRenderProcessGone'])('reports the end of its page from %s', (event) => {
    const ended = vi.fn()
    mountScreen(React.createElement(AppFrame, { uri: 'http://hub.test:8080/', reloadKey: 0, onPageEnded: ended }))
    const handler = env.props?.[event]
    expect(typeof handler).toBe('function')
    if (typeof handler === 'function') handler({ nativeEvent: {} })
    expect(ended).toHaveBeenCalledTimes(1)
  })
})
