/**
 * @vitest-environment jsdom
 *
 * planning#1777 — the wall's page whose process the system ended: a new web view, in front at once and otherwise at the
 * next return, a bounded number of times.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'

import i18n from '../../app/i18n.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { bootedWebViewConfigs, emitWebViewTermination, resetWebViewStub, webViewReloads } from '../../testing/webview-control.js'
import { GridLiveEmbed } from '../GridLiveEmbed.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const views = (): number => bootedWebViewConfigs().length
const app = (next: 'active' | 'background'): void => act(() => emitAppState(next))
const end = (): void => act(() => emitWebViewTermination())

async function mount(): Promise<void> {
  mountScreen(
    React.createElement(GridLiveEmbed, {
      devices: [101, 102],
      quality: 'auto',
      layout: 'auto',
      showName: true,
      audioOnIds: [],
      pausedIds: [],
    }),
  )
  await waitFor(() => expect(views()).toBe(1))
}

beforeEach(() => {
  resetStubConnection()
  resetWebViewStub()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
})
afterEach(() => {
  cleanup()
  act(() => emitAppState('active'))
})

describe('the wall page the system ended', () => {
  it('is opened again at once in front', async () => {
    await mount()
    end()
    expect(views()).toBe(2)
  })

  it('is opened again at the next return when it ended away', async () => {
    await mount()
    app('background')
    end()
    expect(views()).toBe(1)
    app('active')
    expect(views()).toBe(2)
  })

  it('is left ended when it keeps ending', async () => {
    await mount()
    end()
    end()
    end()
    end()
    expect(views()).toBe(3)
  })

  it('gets a new web view when a person tries again, not a reload of the ended one', async () => {
    await mount()
    end()
    end()
    end()
    fireEvent.click(screen.getByLabelText(i18n.t('v2.live.retry')))
    expect(views()).toBe(4)
    expect(webViewReloads()).toBe(0)
    end()
    expect(views()).toBe(5)
  })
})
