/**
 * @vitest-environment jsdom
 *
 * The warm-up must be allowed to load the bundled `file://` player, and must not report a dead
 * player after it did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { Image, Platform } from 'react-native'

import { EMBED_ALIVE_TIMEOUT_MS } from '../../live/use-native-embed-source.js'
import { EmbedWarmup } from '../EmbedWarmup.js'

interface CapturedWebView {
  readonly source: { readonly uri: string }
  readonly originWhitelist?: readonly string[]
  readonly onLoadEnd: () => void
}

const state = vi.hoisted(() => ({ props: [] as unknown[], warn: vi.fn() }))

vi.mock('react-native-webview', () => ({
  WebView: (props: unknown) => {
    state.props.push(props)
    return null
  },
}))
vi.mock('../../lib/logger.js', () => ({ log: { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: state.warn } }))
vi.mock('../../connection/boot-timeline.js', () => ({ markBoot: vi.fn() }))
vi.mock('../ServerProvider.js', () => ({ useServer: () => ({ server: { serverUrl: 'https://hub.test' } }) }))

const LOCAL = 'file:///private/var/containers/Bundle/Application/X/App.app/assets/dominevo-embed.html'

function lastWebView(): CapturedWebView {
  return state.props.at(-1) as CapturedWebView
}

describe('EmbedWarmup', () => {
  const os = Platform.OS
  beforeEach(() => {
    vi.useFakeTimers()
    state.props.length = 0
    state.warn.mockClear()
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true, writable: true })
    Object.defineProperty(Image, 'resolveAssetSource', {
      value: () => ({ uri: LOCAL }),
      configurable: true,
      writable: true,
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true, writable: true })
  })

  it('lets the WebView load the bundled file', () => {
    render(React.createElement(EmbedWarmup))
    expect(lastWebView().source.uri).toBe(`${LOCAL}#mode=player`)
    expect(lastWebView().originWhitelist).toEqual(['*'])
  })

  it('reports no dead player once the load ended', () => {
    render(React.createElement(EmbedWarmup))
    act(() => lastWebView().onLoadEnd())
    act(() => vi.advanceTimersByTime(EMBED_ALIVE_TIMEOUT_MS + 1))
    expect(state.warn).not.toHaveBeenCalled()
  })

  it('falls back to the hub copy when the page never loads', () => {
    render(React.createElement(EmbedWarmup))
    act(() => vi.advanceTimersByTime(EMBED_ALIVE_TIMEOUT_MS + 1))
    expect(state.warn).toHaveBeenCalledTimes(1)
    expect(lastWebView().source.uri).toContain('https://hub.test/')
  })
})
