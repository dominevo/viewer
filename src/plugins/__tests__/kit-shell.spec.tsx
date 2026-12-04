/**
 * @vitest-environment jsdom
 *
 * The kit's shell-bar hooks: a plugin screen's header claim is focus-guarded and released on
 * unmount, and an immersive claim is the plugin's own (`plugin:`-prefixed).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'

import { useAppStore } from '../../apps/app-store.js'
import { resetTestFocus, setTestFocused } from '../../testing/focus-control.js'
import { pluginHeaderOf } from '../plugin-chrome.js'
import { toShellSpec, useKitShellHeader, useKitShellImmersive, type KitHeaderSpec } from '../kit-shell.js'
import { useShellHeaderStore } from '../../shell/shell-header-store.js'

function Header({ spec }: { readonly spec: KitHeaderSpec | null }): null {
  useKitShellHeader(spec)
  return null
}
function Immersive({ on }: { readonly on: boolean }): null {
  useKitShellImmersive(on)
  return null
}
const claimed = () => pluginHeaderOf(useShellHeaderStore.getState().owners)

beforeEach(() => {
  resetTestFocus()
  useShellHeaderStore.setState({ owners: [] })
  useAppStore.setState({ immersiveOwners: [] })
})
afterEach(cleanup)

describe('useKitShellHeader', () => {
  it('claims the bar for the focused screen and releases it on unmount', () => {
    const view = render(<Header spec={{ title: 'Movie', form: 'inner', overlay: true }} />)
    expect(claimed()).toMatchObject({ title: 'Movie', form: 'inner', overlay: true })
    view.unmount()
    expect(claimed()).toBeNull()
  })

  it('releases on blur and re-claims on focus', () => {
    render(<Header spec={{ title: 'Series' }} />)
    expect(claimed()?.title).toBe('Series')
    act(() => setTestFocused(false))
    expect(claimed()).toBeNull()
    act(() => setTestFocused(true))
    expect(claimed()?.title).toBe('Series')
  })

  it('null releases; the form defaults to inner', () => {
    const view = render(<Header spec={{ title: 'A' }} />)
    expect(claimed()?.form).toBe('inner')
    view.rerender(<Header spec={null} />)
    expect(claimed()).toBeNull()
  })

  it('maps actions to the shell\'s: a named icon resolves to a glyph, onPress and badge are kept', () => {
    let pressed = 0
    const shell = toShellSpec({ form: 'root', actions: [{ id: 'search', icon: 'search', label: 'Search', onPress: () => void (pressed += 1), badge: true }] })
    const action = shell.actions?.[0]
    expect(shell.form).toBe('root')
    expect(action).toMatchObject({ id: 'search', label: 'Search', badge: true })
    expect(action?.icon).toBeDefined()
    action?.onPress()
    expect(pressed).toBe(1)
  })
})

describe('useKitShellImmersive', () => {
  it('claims a plugin-prefixed owner while on and focused, and releases it', () => {
    const view = render(<Immersive on />)
    expect(useAppStore.getState().immersiveOwners.every((o) => o.startsWith('plugin:'))).toBe(true)
    expect(useAppStore.getState().immersiveOwners).toHaveLength(1)
    view.rerender(<Immersive on={false} />)
    expect(useAppStore.getState().immersiveOwners).toHaveLength(0)
  })
})
