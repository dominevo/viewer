// @vitest-environment jsdom
/** The phone's page: what its WebView is told, and what it does with what the WebView says (planning#1577). */
import React from 'react'
import { cleanup, render } from '@testing-library/react'
import asset from '../../../../assets/pdf/pdf-page.html'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebViewProps } from 'react-native-webview'

const web = vi.hoisted((): { props: WebViewProps | null; posted: string[] } => ({ props: null, posted: [] }))
vi.mock('react-native-webview', () => ({
  WebView: React.forwardRef((props: WebViewProps, ref) => {
    web.props = props
    React.useImperativeHandle(ref, () => ({ postMessage: (text: string) => web.posted.push(text) }), [])
    return null
  }),
}))

import { setTestPlatform } from '../../../testing/platform-control.js'
import { LockedPage } from '../LockedPage.js'
import type { LockedPagePort } from '../locked-page-props.js'

const OWN = 'file:///test/dominevo-embed.html'
const REQUEST = { title: '', loading: true, canGoBack: false, canGoForward: false, lockIdentifier: 0, navigationType: 'other', isTopFrame: true } as const
const NAVIGATION = { title: '', loading: false, canGoBack: false, canGoForward: false, lockIdentifier: 0, navigationType: 'other' } as const

const onBroken = vi.fn<(detail: string, why: 'process-ended' | 'other') => void>()
const onMessage = vi.fn<(raw: unknown) => void>()
const onPort = vi.fn<(port: LockedPagePort | null) => void>()
const show = (): ReturnType<typeof render> => render(React.createElement(LockedPage, { asset, title: 'A page', onPort, onMessage, onBroken, background: 'white' }))

beforeEach(() => {
  Object.assign(web, { props: null, posted: [] })
  vi.clearAllMocks()
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('LockedPage on a phone', () => {
  it('loads its own file and refuses every other address', () => {
    show()
    expect(web.props?.source).toEqual({ uri: OWN })
    const may = web.props?.onShouldStartLoadWithRequest
    expect(may?.({ ...REQUEST, url: OWN })).toBe(true)
    for (const url of ['https://example.com/', 'file:///test/other.html', 'javascript:1']) expect(may?.({ ...REQUEST, url })).toBe(false)
    // Every address must reach that check: one left out of the list goes to the system browser.
    expect(web.props?.originWhitelist).toEqual(['*'])
  })

  it('may read that one file, and keeps nothing', () => {
    show()
    expect(web.props).toMatchObject({
      allowingReadAccessToURL: OWN,
      allowFileAccessFromFileURLs: false,
      allowUniversalAccessFromFileURLs: false,
      setSupportMultipleWindows: false,
      javaScriptCanOpenWindowsAutomatically: false,
      incognito: true,
      cacheEnabled: false,
      domStorageEnabled: false,
      sharedCookiesEnabled: false,
      thirdPartyCookiesEnabled: false,
    })
  })

  it('is not incognito on Android, where that deletes the cookies of the other web views', () => {
    setTestPlatform('android')
    show()
    expect(web.props?.incognito).toBe(false)
  })

  it('is broken once it stands on a foreign address, whoever let it go there', () => {
    show()
    web.props?.onNavigationStateChange?.({ ...NAVIGATION, url: OWN })
    web.props?.onNavigationStateChange?.({ ...NAVIGATION, url: 'about:blank' })
    expect(onBroken).not.toHaveBeenCalled()
    web.props?.onNavigationStateChange?.({ ...NAVIGATION, url: 'https://example.com/?stolen' })
    expect(onBroken).toHaveBeenCalledOnce()
    expect(onBroken.mock.calls[0]?.[1]).toBe('other')
    // The address may carry what the page took: it stays out of the log.
    expect(onBroken.mock.calls[0]?.[0]).not.toContain('example.com')
  })

  it('is broken when its process ends, on either system', () => {
    show()
    const event: unknown = { nativeEvent: {} }
    Reflect.apply(web.props?.onContentProcessDidTerminate ?? (() => undefined), undefined, [event])
    expect(onBroken).toHaveBeenCalledTimes(1)
    Reflect.apply(web.props?.onRenderProcessGone ?? (() => undefined), undefined, [event])
    expect(onBroken).toHaveBeenCalledTimes(2)
    expect(onBroken.mock.calls.map(([, why]) => why)).toEqual(['process-ended', 'process-ended'])
  })

  it('gives a port while it is there', () => {
    const view = show()
    onPort.mock.calls[0]?.[0]?.send({ t: 'zoom', step: 1 })
    expect(web.posted).toEqual(['{"t":"zoom","step":1}'])
    view.unmount()
    expect(onPort).toHaveBeenLastCalledWith(null)
  })
})
