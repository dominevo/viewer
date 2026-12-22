/**
 * @vitest-environment jsdom
 *
 * AppFrames hands the plugin frame the navigation counter of the app store (`launchSeq`): without it two opens at the
 * same entry path look like one launch to the app.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import { useAppStore } from '../app-store.js'
import { AppFrames } from '../AppFrames.js'

vi.mock('../../app/ServerProvider.js', async (orig) => {
  const m = await orig<typeof import('../../app/ServerProvider.js')>()
  return { ...m, useServer: () => ({ ...m.useServer(), server: { id: 'hub-a' } as never }) }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: 'answered',
      apps: [{ addonId: 'a', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'rn-plugin', version: '1' } } }],
    },
  }),
}))
vi.mock('../../plugins/PluginAppFrame.js', async () => {
  const { createElement } = await import('react')
  return {
    PluginAppFrame: ({ launchSeq, initialPath }: { launchSeq?: number; initialPath?: string }) =>
      createElement('div', { 'data-testid': 'plugin-body', 'data-seq': String(launchSeq), 'data-path': initialPath }),
  }
})

beforeEach(() => {
  useAppStore.setState({ hydrated: true, launchSettled: true, active: { appId: null }, entryPath: null, launchSeq: 0 })
})
afterEach(() => {
  cleanup()
  useAppStore.setState({ active: { appId: null } })
})

describe('AppFrames launchSeq', () => {
  it('passes the counter, which moves on a second open at the same entry path', async () => {
    const view = mountScreen(React.createElement(AppFrames), { pathname: '/cameras' })
    act(() => useAppStore.getState().open({ appId: 'media' }, '/?target=day%3A2026-05-01'))
    const first = await view.findByTestId('plugin-body')
    const seq = Number(first.getAttribute('data-seq'))
    expect(Number.isNaN(seq)).toBe(false)
    act(() => useAppStore.getState().open({ appId: 'media' }, '/?target=day%3A2026-05-01'))
    const second = await view.findByTestId('plugin-body')
    expect(second.getAttribute('data-path')).toBe('/?target=day%3A2026-05-01')
    expect(Number(second.getAttribute('data-seq'))).toBe(seq + 1)
  })
})
