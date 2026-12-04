/**
 * @vitest-environment jsdom
 *
 * The media surface inside the shell frame (planning#915): the frame draws the top bar —
 * the root form on a section root (Search + Settings, no bell), the inner form below it —
 * and the screens only DECLARE. The main bottom bar stays away; media keeps its own capsule.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React, { useContext } from 'react'

import { mountScreen } from '../../testing/mount.js'
import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useShellImmersive, useShellRailShown } from '../../apps/use-shell.js'
import { TopInsetSpentContext } from '../../navigation/shell-top-inset.js'
import { useShellHeader } from '../../shell/use-shell-header.js'
import { ShellFrame } from '../../shell/ShellFrame.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'
import { MediaBrowseLayout } from '../MediaBrowseLayout.js'
import { MEDIA_SEARCH_ACTION_ID } from '../media-header.js'
import { MediaSettingsScreen } from '../MediaSettingsScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

function frame(pathname: string, child: React.ReactElement): ReturnType<typeof mountScreen> {
  setTestPathname(pathname)
  return mountScreen(React.createElement(ShellFrame, null, child), { pathname })
}

afterEach(() => {
  cleanup()
  resetRouterStub()
  useShellHeaderStore.setState({ owners: [] })
})

describe('media in the shell frame', () => {
  it('a section root wears the root bar: its title, Search and Settings, no bell, no main bottom bar', () => {
    const view = frame('/media/series', React.createElement(MediaBrowseLayout))
    const bar = view.getByTestId('shell-top-bar')
    expect(bar.textContent).toContain('Series')
    expect(view.queryByTestId('shell-back')).toBeNull()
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

  it('an inner page wears the inner bar: Back and its title, no avatar, no capsule', () => {
    const view = frame('/media/settings', React.createElement(MediaSettingsScreen))
    expect(view.getByTestId('shell-back')).toBeTruthy()
    expect(view.getByTestId('shell-top-bar').textContent).toContain('Media settings')
    expect(view.queryByTestId('bottom-nav')).toBeNull()
  })
})

function Page({ overlay }: { readonly overlay?: boolean }): React.JSX.Element {
  useShellHeader({ overlay, actions: [] })
  const spent = useContext(TopInsetSpentContext)
  return React.createElement('div', { 'data-testid': 'page', 'data-inset-spent': String(spent) })
}

describe('the overlay bar', () => {
  it('declared: transparent bar, the page keeps the top inset for itself', () => {
    const view = frame('/media/movie/m1', React.createElement(Page, { overlay: true }))
    expect(view.getByTestId('page').getAttribute('data-inset-spent')).toBe('false')
    expect(getComputedStyle(view.getByTestId('shell-top-bar')).backgroundColor).toMatch(/transparent|rgba\(0, 0, 0, 0\)/)
    expect(view.getByTestId('shell-back')).toBeTruthy()
  })

  it('not declared: the solid bar spends the inset as before', () => {
    const view = frame('/media/search', React.createElement(Page))
    expect(view.getByTestId('page').getAttribute('data-inset-spent')).toBe('true')
    expect(getComputedStyle(view.getByTestId('shell-top-bar')).backgroundColor).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/)
  })
})

function Player(): React.JSX.Element {
  useShellImmersive(true)
  const rail = useShellRailShown()
  return React.createElement('div', { 'data-testid': 'rail', 'data-shown': String(rail) })
}

describe('the player', () => {
  it('claims immersive as production does: no top bar, no bottom bar, no rail', () => {
    useShellHeaderStore.setState({ owners: [] })
    const view = frame('/media/play/e1', React.createElement(Player))
    expect(view.queryByTestId('shell-top-bar')).toBeNull()
    expect(view.queryByTestId('bottom-nav')).toBeNull()
    expect(view.getByTestId('rail').getAttribute('data-shown')).toBe('false')
  })
})

describe('media screens declare their header, they never draw one', () => {
  it('no media screen or component draws a top bar, a Back chevron or reads the top inset for one', () => {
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
      expect(src, rel).not.toMatch(/MediaTopBar|ChevronLeft|ArrowLeft|BackButton|insets\.top/)
    }
  })

  it('the section layout and the detail pages claim into the frame; the player is immersive', () => {
    expect(read('media/MediaBrowseLayout.tsx')).toContain('useShellHeader(')
    expect(read('media/MediaMovieScreen.tsx')).toContain('useShellHeader(')
    expect(read('media/MediaSeriesScreen.tsx')).toContain('useShellHeader(')
    expect(read('media/MediaPlayerScreen.tsx')).toContain('useShellImmersive(true)')
  })
})
