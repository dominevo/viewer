// @vitest-environment jsdom
/** The web's page: the frame it draws, whom it listens to, and what a second document in it means (planning#1577). */
import React from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import asset from '../../../../assets/pdf/pdf-page.html'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LockedPage } from '../LockedPage.web.js'

const onBroken = vi.fn<(detail: string, why: 'process-ended' | 'other') => void>()
const onMessage = vi.fn<(raw: unknown) => void>()
const show = (): HTMLIFrameElement => {
  const { container } = render(React.createElement(LockedPage, { asset, title: 'A page', onPort: () => undefined, onMessage, onBroken, background: 'white' }))
  const frame = container.querySelector('iframe')
  if (frame === null) throw new Error('no frame')
  return frame
}
const post = (source: MessageEventSource | null, data: string): void => {
  window.dispatchEvent(new MessageEvent('message', { data, source }))
}

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('LockedPage on the web', () => {
  it('is a frame with scripts and nothing else', () => {
    const frame = show()
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('src')).toBe('file:///test/dominevo-embed.html')
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('hears its own frame and no other window', () => {
    const frame = show()
    post(window, 'from the app window')
    post(null, 'from nobody')
    expect(onMessage).not.toHaveBeenCalled()
    post(frame.contentWindow, 'hello')
    expect(onMessage).toHaveBeenCalledExactlyOnceWith('hello')
  })

  it('is broken when a second document loads in the frame', () => {
    const frame = show()
    // jsdom may have told of the first one by itself.
    if (onBroken.mock.calls.length === 0) fireEvent.load(frame)
    expect(onBroken).not.toHaveBeenCalled()
    fireEvent.load(frame)
    expect(onBroken).toHaveBeenCalled()
  })
})
