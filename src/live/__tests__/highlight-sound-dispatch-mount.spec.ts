/**
 * @vitest-environment jsdom
 *
 * planning#936 — a `highlightSound` the page posts reaches the host's tone
 * player, on BOTH native hosts: the single-camera player and the grid wall.
 * Mounted, so removing either dispatch turns this red.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage } from '../../testing/webview-control.js'
import { useHighlightToneStore } from '../highlight-sound-host.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { GridLiveEmbed } from '../../grid-embed/GridLiveEmbed.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const SOUND = { type: 'highlightSound', deviceId: 101, tone: 'chime', volume: 'high' }

beforeEach(() => useHighlightToneStore.getState().clear())
afterEach(cleanup)

describe('highlightSound from the page', () => {
  it('is played by the host on the single-camera player', () => {
    mountScreen(React.createElement(LiveViewWebView, { deviceId: 101 }))
    act(() => emitWebViewMessage(SOUND))
    expect(useHighlightToneStore.getState().request).toMatchObject({ tone: 'chime', volume: 'high' })
  })

  it('is played by the host on the grid wall', () => {
    mountScreen(
      React.createElement(GridLiveEmbed, {
        devices: [101],
        quality: 'auto',
        layout: 'auto',
        showName: true,
        audioOnIds: [],
        pausedIds: [],
      } as React.ComponentProps<typeof GridLiveEmbed>),
    )
    act(() => emitWebViewMessage(SOUND))
    expect(useHighlightToneStore.getState().request).toMatchObject({ tone: 'chime', volume: 'high' })
  })
})
