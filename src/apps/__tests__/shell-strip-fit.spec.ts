/**
 * @vitest-environment jsdom
 *
 * The strip fits a plugin's declared actions to the bar's width (planning#964): the title keeps its
 * room and a plugin root with no Back is not charged for one. Reload and "About this app" are always
 * behind ⋯, after the app's own entries.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { Plus } from '../../lib/icons.js'
import { mountScreen } from '../../testing/mount.js'
import type { ShellActionDecl, ShellHeaderSpec } from '../../shell/shell-frame-types.js'
import { ShellStrip } from '../ShellStrip.js'
import { useAppInfoStore } from '../app-info-store.js'
import { useAppStore } from '../app-store.js'

const env = vi.hoisted(() => ({ width: 390 }))

vi.mock('react-native', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useWindowDimensions: () => ({ width: env.width, height: 844, scale: 1, fontScale: 1 }),
}))
vi.mock('../ShellAppTile.js', () => ({ ShellAppTile: () => null }))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const action = (id: string): ShellActionDecl => ({ id, icon: Plus, label: id, onPress: () => undefined, testID: `act-${id}` })

function strip(width: number, actions: readonly string[], opts: { back?: boolean } = {}): ReturnType<typeof mountScreen> {
  env.width = width
  const header: ShellHeaderSpec = { title: 'Plugin', actions: actions.map(action), overflowActions: [] }
  return mountScreen(
    React.createElement(ShellStrip, {
      title: 'App',
      railShown: true,
      back: false,
      onReload: () => undefined,
      header,
      ...(opts.back ? { onHeaderBack: () => undefined } : {}),
    }),
  )
}

afterEach(() => {
  cleanup()
  useAppStore.setState({ active: { appId: null } })
  useAppInfoStore.setState({ openAppId: null })
})

describe('ShellStrip fit', () => {
  it('moves the last actions behind ⋯ when the row is narrow, keeping the title its room', () => {
    const { queryByTestId } = strip(320, ['a', 'b', 'c'], { back: true })
    expect(queryByTestId('act-a')).not.toBeNull()
    expect(queryByTestId('act-c')).toBeNull()
    expect(queryByTestId('shell-strip-overflow')).not.toBeNull()
  })

  it('keeps reload behind ⋯ even when everything would fit', async () => {
    const view = strip(900, ['a', 'b'])
    expect(view.queryByTestId('act-b')).not.toBeNull()
    expect(view.queryByTestId('app-strip-reload')).toBeNull()
    fireEvent.click(view.getByTestId('shell-strip-overflow'))
    expect(await screen.findByTestId('app-strip-reload')).toBeTruthy()
  })

  it('does not charge a plugin root with no Back for one', () => {
    // 2 actions + ⋯ = 3 buttons: fits without a Back, not once a Back is charged.
    // At 280 pt three buttons fit beside the title's minimum, but not once a 44 pt Back is charged.
    const withBack = strip(280, ['a', 'b'], { back: true })
    const backInline = withBack.queryByTestId('act-b') !== null
    cleanup()
    const noBack = strip(280, ['a', 'b'])
    expect(noBack.queryByTestId('act-b')).not.toBeNull()
    expect(backInline).toBe(false)
  })

  describe('About this app', () => {
    it('is behind ⋯ even when everything else fits, and the app on screen is what it opens', async () => {
      useAppStore.setState({ active: { appId: 'plug' } })
      const view = strip(900, ['a', 'b'])
      expect(view.queryByTestId('app-strip-about')).toBeNull()
      fireEvent.click(view.getByTestId('shell-strip-overflow'))
      const about = await screen.findByTestId('app-strip-about')
      const reload = screen.getByTestId('app-strip-reload')
      expect(reload.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      fireEvent.click(about)
      expect(useAppInfoStore.getState().openAppId).toBe('plug')
    })

    it('charges the ⋯ it needs to the row, so the title keeps its room on a narrow bar', () => {
      useAppStore.setState({ active: { appId: 'plug' } })
      const view = strip(320, ['a', 'b', 'c'], { back: true })
      expect(view.queryByTestId('act-c')).toBeNull()
      expect(view.queryByTestId('shell-strip-overflow')).not.toBeNull()
    })

    it('is not offered when no app is on screen', async () => {
      const view = strip(900, [])
      fireEvent.click(view.getByTestId('shell-strip-overflow'))
      expect(await screen.findByTestId('app-strip-reload')).toBeTruthy()
      expect(screen.queryByTestId('app-strip-about')).toBeNull()
    })
  })
})
