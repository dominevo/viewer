/**
 * @vitest-environment jsdom
 *
 * Settings → About → Versions (planning#1229): columns on a wide screen, compact rows with a ⋯ menu on a
 * phone, a failure's reason on the row, and the read-only row where there is no viewer-OTA channel.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { IPAD_LANDSCAPE, IPHONE_PORTRAIT, setTestViewport } from '../../../testing/viewport-control.js'
import { VersionsList } from '../VersionsList.js'
import { WebVersionsSection } from '../VersionsSection.js'
import { VIEWER_WEB_MOUNT, parseAppInfos } from '../../../apps/app-catalog.js'
import type { VersionRowModel } from '../version-list-model.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const rows: readonly VersionRowModel[] = [
  { id: 'viewer-bundle', label: 'Cameras bundle', sub: 'Delivered by the hub', installed: '0.1.91', available: '—', state: { kind: 'failed', reason: 'A file is missing on the hub' }, actions: ['check', 'redownload'] },
  { id: 'bench', label: 'Benchmark', sub: 'Hosted app', installed: '2.0.3', available: '—', state: { kind: 'none' }, actions: [] },
]

const mount = (onAction = vi.fn()) => {
  mountScreen(React.createElement(VersionsList, { rows, onAction, busyRow: null, appsStatus: 'answered' }), { hub: {} })
  return onAction
}

afterEach(cleanup)

describe('VersionsList on a phone', () => {
  it('draws compact rows, names the failure reason, and offers the actions in a ⋯ sheet', () => {
    setTestViewport(IPHONE_PORTRAIT)
    const onAction = mount()
    expect(screen.queryByText('Component')).toBeNull()
    expect(screen.getByText('A file is missing on the hub')).toBeTruthy()
    expect(screen.queryByTestId('version-menu-bench')).toBeNull()
    fireEvent.click(screen.getByTestId('version-menu-viewer-bundle'))
    const sheet = screen.getByTestId('version-actions-sheet')
    expect(within(sheet).getByText('Check now')).toBeTruthy()
    fireEvent.click(within(sheet).getByTestId('version-action-redownload'))
    expect(onAction).toHaveBeenCalledWith('viewer-bundle', 'redownload')
  })
})

describe('VersionsList on a wide screen', () => {
  it('draws the four columns and the row actions as buttons', () => {
    setTestViewport(IPAD_LANDSCAPE)
    const onAction = mount()
    for (const head of ['Component', 'Installed', 'Available', 'State']) expect(screen.getByText(head)).toBeTruthy()
    fireEvent.click(screen.getByTestId('version-action-viewer-bundle-check'))
    expect(onAction).toHaveBeenCalledWith('viewer-bundle', 'check')
    expect(screen.queryByTestId('version-action-bench-check')).toBeNull()
  })
})

describe('VersionsList columns', () => {
  it('hides the Available and State columns when no row reports a state (the web build)', () => {
    setTestViewport(IPAD_LANDSCAPE)
    mountScreen(React.createElement(VersionsList, { rows: [rows[1]!], onAction: vi.fn(), busyRow: null, appsStatus: 'answered' }), { hub: {} })
    expect(screen.getByText('Installed')).toBeTruthy()
    expect(screen.queryByText('Available')).toBeNull()
    expect(screen.queryByText('State')).toBeNull()
  })
})

describe('the web build', () => {
  it('lists the hosted viewer app once: the same build as "This build" is not shown twice', () => {
    setTestViewport(IPHONE_PORTRAIT)
    const hosted = { addonId: 'addon-viewer', app: { id: 'viewer', label: { key: 'apps.viewer', fallback: 'Cameras' }, icon: { kind: 'glyph', name: 'monitor' }, entry: { kind: 'web', path: VIEWER_WEB_MOUNT, auth: 'session-cookie' }, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } }
    const apps = parseAppInfos([hosted]) ?? []
    expect(apps).toHaveLength(1)
    mountScreen(React.createElement(WebVersionsSection, { catalog: { status: 'answered', apps }, onOpenApp: vi.fn() }), { hub: {} })
    expect(screen.getAllByText('Cameras')).toHaveLength(1)
  })

  it('lists the viewer read-only: its installed version, no state, no actions', () => {
    setTestViewport(IPHONE_PORTRAIT)
    mountScreen(React.createElement(WebVersionsSection, { catalog: { status: 'answered', apps: [] }, onOpenApp: vi.fn() }), { hub: {} })
    const row = screen.getByTestId('about-app-app-web')
    expect(within(row).getByText('Cameras')).toBeTruthy()
    expect(screen.queryByTestId('version-menu-app-web')).toBeNull()
  })
})
