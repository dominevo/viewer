/**
 * @vitest-environment jsdom
 *
 * A framed WEB app under a shell page is hidden (display none, no pointer events) but stays mounted, and is shown again
 * after (planning#1267).
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { setAdminFrameForTest } from '../../shell/admin-frame.js'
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
      apps: [{ addonId: 'a', app: { id: 'web1', label: { key: 'apps.web1', fallback: 'web1' }, entry: { kind: 'web', path: '/web1/', auth: 'session-cookie' } } }],
    },
  }),
}))
const tally = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }))
vi.mock('../EmbeddedApp.js', async () => {
  const { createElement, useEffect } = await import('react')
  return {
    EmbeddedApp: () => {
      useEffect(() => {
        tally.mounts += 1
        return () => void (tally.unmounts += 1)
      }, [])
      return createElement('div', { 'data-testid': 'embedded' })
    },
  }
})

beforeEach(() => {
  resetStubConnection()
  setTestPlatform('web')
  setAdminFrameForTest(false)
  tally.mounts = 0
  tally.unmounts = 0
  useAppStore.setState({ hydrated: true, launchSettled: true, launchPreference: 'last', lastApp: null, active: { appId: 'web1' }, carried: null })
})
afterEach(() => {
  cleanup()
  setAdminFrameForTest(null)
})

function Host(): React.ReactElement {
  const [, setN] = React.useState(0)
  hostBump.run = () => setN((n) => n + 1)
  return React.createElement(AppFrames)
}
const hostBump = { run: () => undefined as void }

describe('AppFrames web frame under a shell page', () => {
  it('is display none with no pointer events under /general-settings, and visible again after', async () => {
    const view = mountScreen(React.createElement(Host), { pathname: '/cameras' })
    await act(async () => {
      await vi.dynamicImportSettled()
    })
    // react-native-web turns `display: none` and `pointerEvents` into atomic classes: compare the class lists.
    const frame = (): HTMLElement => view.getByTestId('app-host-frame')
    const shown = frame().className
    setTestPathname('/general-settings')
    act(() => hostBump.run())
    const hidden = frame().className
    expect(hidden).not.toBe(shown)
    expect(hidden).toMatch(/display-none|r-display-/)
    expect(hidden).toMatch(/pointerEvents-none|pointer-events-none|r-pointerEvents-/)
    expect(useAppStore.getState().active.appId).toBe('web1')
    setTestPathname('/cameras')
    act(() => hostBump.run())
    expect(frame().className).toBe(shown)
    expect(tally).toEqual({ mounts: 1, unmounts: 0 })
  })
})
