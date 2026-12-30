/**
 * @vitest-environment jsdom
 *
 * planning#1368: a live picture that does not come for long leads to the live protocol in the Cameras settings, and
 * that page opens at the row.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { UIManager } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { TimelineFaultNotice } from '../../components/camera/theater/TimelineFaultNotice.js'
import type { TimelineFault } from '../../components/camera/theater/timeline-faults.js'
import { SettingsScreen } from '../../screens/SettingsScreen.js'
import { mountScreen } from '../../testing/mount.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { LIVE_PROTOCOL_HREF } from '../LiveProtocolLink.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const LINK = 'Change live protocol'

describe('the notice of a picture that did not come', () => {
  const notice = (more: Partial<TimelineFault> = {}): void => {
    const fault: TimelineFault = { source: 'stream', sources: ['stream'], phase: 'failed', reason: 'No picture yet.', ...more }
    mountScreen(React.createElement(TimelineFaultNotice, { faults: [fault], onRetry: vi.fn(), onDismiss: vi.fn() }), { hub: {} })
  }

  it('links to the live protocol when it has been long, and the retry stays', () => {
    notice({ offersProtocol: true })
    expect(screen.getByText('No picture yet.')).toBeTruthy()
    expect(screen.getByLabelText('Retry — No picture yet.')).toBeTruthy()
    fireEvent.click(screen.getByText(LINK))
    expect(routerCalls()).toEqual([{ kind: 'push', target: LIVE_PROTOCOL_HREF }])
  })

  it('has no link before that', () => {
    notice()
    expect(screen.queryByText(LINK)).toBeNull()
  })

  it('has room for a sentence that says what helps', () => {
    const lines = (): string => screen.getByText('No picture yet.').style.getPropertyValue('-webkit-line-clamp')
    notice()
    const short = lines()
    cleanup()
    notice({ offersProtocol: true })
    expect([short, lines()]).toEqual(['', '4'])
  })
})

describe('the Cameras settings opened from there', () => {
  const open = (params: Record<string, string>): { scrolled: ReturnType<typeof vi.fn> } => {
    const scrolled = vi.fn()
    vi.spyOn(UIManager, 'measureLayout').mockImplementation((_row, _content, _fail, done) => done(0, 480, 300, 60))
    // jsdom scrolls nothing.
    Element.prototype.scroll = scrolled
    mountScreen(React.createElement(SettingsScreen), { hub: {}, params })
    return { scrolled }
  }

  it('scrolls to the row, once', async () => {
    const { scrolled } = open(Object.fromEntries(new URLSearchParams(LIVE_PROTOCOL_HREF.split('?')[1])))
    await act(async () => undefined)
    expect(scrolled.mock.calls[0]?.[0]).toMatchObject({ top: 480 })
    expect(routerCalls()).toContainEqual({ kind: 'setParams', target: { show: undefined } })
  })

  it('stays at the top when it is opened by itself', async () => {
    const { scrolled } = open({})
    await act(async () => undefined)
    expect(scrolled).not.toHaveBeenCalled()
  })
})
