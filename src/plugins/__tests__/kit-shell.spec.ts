/**
 * @vitest-environment jsdom
 *
 * The kit's shell hook: an immersive claim is the plugin's own (`plugin:`-prefixed). A plugin never
 * declares into the shell bar (planning#956): its toolbar is `kit-toolbar.tsx`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import React from 'react'

import { useAppStore } from '../../apps/app-store.js'
import { resetTestFocus } from '../../testing/focus-control.js'
import { useKitShellImmersive } from '../kit-shell.js'

function Immersive({ on }: { readonly on: boolean }): null {
  useKitShellImmersive(on)
  return null
}

beforeEach(() => {
  resetTestFocus()
  useAppStore.setState({ immersiveOwners: [] })
})
afterEach(cleanup)

describe('useKitShellImmersive', () => {
  it('claims a plugin-prefixed owner while on and focused, and releases it', () => {
    const view = render(React.createElement(Immersive, { on: true }))
    expect(useAppStore.getState().immersiveOwners.every((o) => o.startsWith('plugin:'))).toBe(true)
    expect(useAppStore.getState().immersiveOwners).toHaveLength(1)
    view.rerender(React.createElement(Immersive, { on: false }))
    expect(useAppStore.getState().immersiveOwners).toHaveLength(0)
  })
})
