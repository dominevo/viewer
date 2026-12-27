/**
 * @vitest-environment jsdom
 *
 * Settings → About lists the Hub and the Apps (planning#1220): a plugin's short version, the
 * addon id for a web app, the hub's version only when the hub says it, and a catalog that has not
 * answered says so. A row opens the shared "About this app" sheet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../../testing/mount.js'
import { HOST_API } from '../../../plugins/host-registry.js'
import { AppInfoSheet } from '../../../apps/AppInfoSheet.js'
import { useAppInfoStore } from '../../../apps/app-info-store.js'
import { parseAppInfos } from '../../../apps/app-catalog.js'
import { AboutSection } from '../AppSegment.js'
import { WebVersionsSection } from '../VersionsSection.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const app = (id: string, entry: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  ...extra,
  app: { id, label: { key: `apps.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'monitor' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const PLUGIN = app('media', { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: HOST_API + 1, version: '0.1.51+abc123def456' })
const WEB = app('docs', { kind: 'web', path: '/docs', auth: 'handoff' })
const Both = (): React.JSX.Element => React.createElement(React.Fragment, null, React.createElement(AboutSection), React.createElement(AppInfoSheet))

beforeEach(() => useAppInfoStore.setState({ openAppId: null, loadedFrom: {} }))
afterEach(cleanup)

describe('Settings → About → Apps', () => {
  it('a browser shows a plugin by the short version the hub lists, a web app by its addon version (unknown from an older hub)', () => {
    mountScreen(React.createElement(WebVersionsSection, { catalog: { status: 'answered', apps: parseAppInfos([PLUGIN, WEB]) ?? [] }, onOpenApp: vi.fn() }), { hub: {} })
    expect(within(screen.getByTestId('about-app-media')).getByText('0.1.51')).toBeTruthy()
    expect(within(screen.getByTestId('about-app-docs')).getByText('Unknown')).toBeTruthy()
  })

  it('a phone names the copy it holds, so an app nothing was read of yet is not given the listed version', async () => {
    mountScreen(React.createElement(AboutSection), { hub: { 'apps.listApps': [PLUGIN] } })
    const media = await screen.findByTestId('about-app-media')
    expect(within(media).queryByText('0.1.51')).toBeNull()
    expect(within(media).getByText('Unknown')).toBeTruthy()
  })

  it('a catalog that has not answered says so, never an empty list', () => {
    mountScreen(React.createElement(AboutSection), { hub: {} })
    expect(within(screen.getByTestId('about-apps')).getByText('Loading apps…')).toBeTruthy()
  })

  it('a row opens the sheet with the build, both host APIs and the incompatibility', async () => {
    useAppInfoStore.getState().publishLoadedFrom('media', 'cache')
    mountScreen(React.createElement(Both), { hub: { 'apps.listApps': [PLUGIN] } })
    fireEvent.click(await screen.findByTestId('about-app-media'))
    const sheet = await screen.findByTestId('app-info-sheet')
    expect(within(sheet).getByTestId('app-info-build').textContent).toContain('abc123def456')
    expect(within(sheet).getByTestId('app-info-builtFor').textContent).toContain(String(HOST_API + 1))
    expect(within(sheet).getByTestId('app-info-hostApi').textContent).toContain(String(HOST_API))
    expect(within(sheet).getByTestId('app-info-providedBy').textContent).toContain('addon-media')
    expect(within(sheet).getByTestId('app-info-loadedFrom').textContent).toContain('cache')
    expect(within(sheet).getByTestId('app-info-needs-update')).toBeTruthy()
  })
})

describe('Settings → About → Hub', () => {
  it('shows the version system.getVersion answers', async () => {
    mountScreen(React.createElement(AboutSection), { hub: { 'system.getVersion': { serverVersion: '0.9.4' } } })
    await vi.waitFor(() => expect(screen.getByTestId('about-hub-version').textContent).toContain('0.9.4'))
  })

  it('an older hub keeps the row and says Unknown, with no error', async () => {
    mountScreen(React.createElement(AboutSection), { hub: { 'system.getVersion': {} } })
    expect(within(screen.getByTestId('about-hub-version')).getByText('Unknown')).toBeTruthy()
  })
})
