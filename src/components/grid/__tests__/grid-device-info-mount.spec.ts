/**
 * @vitest-environment jsdom
 *
 * The device-information pill on the GRID: the embed host draws it over the
 * WebView / iframe, on every platform (the grid has one renderer).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { DEFAULTS, useSettingsStore } from '../../../store/settings-store.js'
import { GridLiveEmbed } from '../../../grid-embed/GridLiveEmbed.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

/** The GRID's own position: the global setting must not leak into a wall. */
let position: 'off' | 'top-right' = 'off'
function setPosition(next: 'off' | 'top-right'): void {
  position = next
  useSettingsStore.setState({ settings: { ...DEFAULTS, deviceInfo: 'off' } })
}

const PROPS = {
  devices: [1, 2],
  quality: 'auto',
  layout: 'auto',
  showName: true,
  audioOnIds: [],
  pausedIds: [],
  highlight: { motionColor: '#fff', audioColor: '#fff', detectionColor: '#fff', thickness: 2 },
} as never

describe.each([
  ['GridLiveEmbed (native WebView)', () => React.createElement(GridLiveEmbed, { ...(PROPS as object), deviceInfo: position } as never)],
])('%s', (_name, make) => {
  beforeEach(() => cleanup())
  afterEach(() => cleanup())

  it('renders the device-information pill when enabled', () => {
    setPosition('top-right')
    mountScreen(make())
    expect(screen.queryByTestId('device-info-overlay')).not.toBeNull()
    expect(screen.queryByTestId('device-info-clock')).not.toBeNull()
  })

  it('draws ONE pill for the whole wall, however many cameras it has', () => {
    setPosition('top-right')
    mountScreen(make())
    expect(screen.queryAllByTestId('device-info-overlay')).toHaveLength(1)
  })

  it('does not render it when the setting is off', () => {
    setPosition('off')
    mountScreen(make())
    expect(screen.queryByTestId('device-info-overlay')).toBeNull()
  })
})

describe('GridLiveEmbed.web (PWA iframe)', () => {
  // The iframe host needs a signed-in server URL to leave its error branch, which
  // the mount harness does not fake; pin the wiring on the source instead.
  it('mounts the same GridDeviceInfo element as the native embed', () => {
    const src = readFileSync(join(process.cwd(), 'src/grid-embed/GridLiveEmbed.web.tsx'), 'utf8')
    expect(src).toContain("import { GridDeviceInfo } from '../components/grid/GridDeviceInfo.js'")
    expect(src).toContain("<GridDeviceInfo position={deviceInfo ?? 'off'} />")
  })
})
