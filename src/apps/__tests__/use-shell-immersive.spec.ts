/**
 * @vitest-environment jsdom
 *
 * The rail steps aside only for a FOCUSED screen that owns the window (planning#866): a grid left
 * mounted under a pushed camera does not hold it, and two screens' set/clear never race.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { resetTestFocus, setTestFocused } from '../../testing/focus-control.js'
import { useAppStore } from '../app-store.js'
import { useShellImmersive } from '../use-shell.js'

function Probe({ on }: { readonly on: boolean }): null {
  useShellImmersive(on)
  return null
}
const owner = (): React.ReactElement => React.createElement(Probe, { on: true })

const owners = (): number => useAppStore.getState().immersiveOwners.length

beforeEach(() => {
  resetTestFocus()
  useAppStore.setState({ immersiveOwners: [] })
})
afterEach(cleanup)

describe('useShellImmersive', () => {
  it('a grid covered by a pushed camera no longer hides the rail', () => {
    render(owner())
    expect(owners()).toBe(1)
    act(() => setTestFocused(false))
    expect(owners()).toBe(0)
    act(() => setTestFocused(true))
    expect(owners()).toBe(1)
  })

  it('the old screen cleanup does not clear the claim of the new one', () => {
    const old = render(owner())
    render(owner())
    expect(owners()).toBe(2)
    old.unmount()
    expect(owners()).toBe(1)
  })

  it('the claim is made in a layout effect, so the first painted frame has no rail', () => {
    // A renderer flushes passive effects inside act(), so only the source tells the two apart.
    const src = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'use-shell.ts'), 'utf8')
    const hook = src.slice(src.indexOf('export function useShellImmersive'), src.indexOf('/** The hub'))
    expect(hook).toContain('useLayoutEffect(')
    expect(hook).not.toMatch(/\buseEffect\(/)
  })
})
