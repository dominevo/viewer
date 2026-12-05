/**
 * @vitest-environment jsdom
 *
 * The media surface inside the shell frame (planning#915, planning#956): the frame draws ONE
 * constant bar that names the app; each media screen draws its own section toolbar in the page
 * (title + Search / Settings on a section root, Back on a page below it). No screen retitles the
 * bar, overlays it or hides it; the player is the same bar too (video fullscreen is the user's).
 * The main bottom bar stays away; media keeps its own capsule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'
import { MediaBrowseLayout } from '../MediaBrowseLayout.js'
import { MEDIA_SEARCH_ACTION_ID } from '../media-header.js'
import { IPHONE_PORTRAIT, setTestViewport } from '../../testing/viewport-control.js'
import { MediaSettingsScreen } from '../MediaSettingsScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

vi.mock('../../data/use-apps.js', () => ({
  useAppCatalog: () => ({
    refetch: () => undefined,
    catalog: {
      status: 'answered',
      apps: [
        { addonId: 'addon-media', app: { id: 'media', label: { key: 'apps.media', fallback: 'Media' }, entry: { kind: 'native', route: '/media' } } },
      ],
    },
  }),
}))
vi.mock('../../apps/use-shell.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../apps/use-shell.js')>()),
}))

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

function frame(pathname: string, child: React.ReactElement): ReturnType<typeof mountScreen> {
  setTestPathname(pathname)
  return mountScreen(React.createElement(ShellFrame, null, child), { pathname })
}

beforeEach(() => setTestViewport(IPHONE_PORTRAIT))
afterEach(() => {
  cleanup()
  resetRouterStub()
  useShellHeaderStore.setState({ owners: [] })
})

describe('media in the shell frame', () => {
  it('a section root wears the constant bar (the app name) and its own toolbar: title, Search, Settings', () => {
    const view = frame('/media/series', React.createElement(MediaBrowseLayout))
    expect(view.getByTestId('shell-top-bar').textContent).toContain('Media')
    expect(view.getByTestId('shell-top-bar').textContent).not.toContain('Series')
    const toolbar = view.getByTestId('screen-toolbar')
    expect(toolbar.textContent).toContain('Series')
    expect(view.queryByTestId('toolbar-back')).toBeNull()
    expect(view.queryByTestId('shell-top-bar-bell')).toBeNull()
    expect(view.queryByTestId('bottom-nav')).toBeNull()
    expect(view.getByLabelText('Search')).toBeTruthy()
    expect(view.getByLabelText('Media settings')).toBeTruthy()
  })

  it('Search opens the search page', () => {
    const view = frame('/media', React.createElement(MediaBrowseLayout))
    const search = view.getAllByRole('button').find((b) => b.id === MEDIA_SEARCH_ACTION_ID || b.getAttribute('aria-label') === 'Search')
    expect(search).toBeTruthy()
    fireEvent.click(search as HTMLElement)
    expect(routerCalls().map((c) => c.target)).toContain('/media/search')
  })

  it('an inner page keeps the same bar and has Back and its title in the toolbar, no capsule', () => {
    const view = frame('/media/settings', React.createElement(MediaSettingsScreen))
    expect(view.getByTestId('shell-top-bar').textContent).toContain('Media')
    expect(view.getByTestId('toolbar-back')).toBeTruthy()
    expect(view.getByTestId('screen-toolbar').textContent).toContain('Media settings')
    expect(view.queryByTestId('bottom-nav')).toBeNull()
  })

  it('the player wears the same bar as everything else', () => {
    const view = frame('/media/play/e1', React.createElement('div', null, 'player'))
    expect(view.getByTestId('shell-top-bar').textContent).toContain('Media')
  })
})

describe('media screens never write into the shell bar', () => {
  it('no media screen draws a bar of its own, reads the top inset for one or claims the shell header', () => {
    for (const rel of [
      'media/MediaBrowseLayout.tsx',
      'media/MediaHomeScreen.tsx',
      'media/MediaBrowseScreen.tsx',
      'media/MediaMovieScreen.tsx',
      'media/MediaSeriesScreen.tsx',
      'media/MediaSearchScreen.tsx',
      'media/MediaSettingsScreen.tsx',
    ]) {
      const src = read(rel)
      expect(src, rel).not.toMatch(/MediaTopBar|ChevronLeft|ArrowLeft|BackButton|insets\.top|useShellHeader\(/)
    }
    expect(read('media/MediaPlayerScreen.tsx')).not.toMatch(/useShellHeader\(|MediaTopBar/)
  })

  it('the section layout and the detail pages draw the shared toolbar; the player holds no immersive claim', () => {
    expect(read('media/MediaBrowseLayout.tsx')).toContain('<ScreenToolbar')
    expect(read('media/MediaMovieScreen.tsx')).toContain('<ScreenToolbar')
    expect(read('media/MediaSeriesScreen.tsx')).toContain('<ScreenToolbar')
    expect(read('media/MediaPlayerScreen.tsx')).not.toContain('useShellImmersive')
  })
})
