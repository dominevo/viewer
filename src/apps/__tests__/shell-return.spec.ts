/**
 * @vitest-environment jsdom
 *
 * Back gives the sheet back (planning#1223): a sheet row records where it came from, the Settings screen that took the push
 * owns the return, and popping THAT screen (any gesture is an unmount) reopens the sheet; any other navigation forgets it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'

import { resetTestFocus, setTestFocused } from '../../testing/focus-control.js'
import { setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../app-store.js'
import { blurForgetsShellReturn } from '../shell-return.js'
import { useShellReturn } from '../use-shell-return.js'

function SettingsRoot(): null {
  useShellReturn()
  return null
}

const store = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()

beforeEach(() => {
  resetTestFocus()
  setTestPathname('/general-settings')
  useAppStore.setState({ shellSheet: null, shellReturn: null })
})
afterEach(cleanup)

describe('the shell return', () => {
  it('popping the Settings the sheet opened reopens that sheet, once', () => {
    store().recordShellReturn('full')
    const screen = render(React.createElement(SettingsRoot))
    expect(store().shellReturn).toEqual({ kind: 'full', owner: expect.any(String) })
    screen.unmount()
    expect(store().shellSheet).toBe('full')
    expect(store().shellReturn).toBeNull()
  })

  it('remembers WHICH sheet: the rail\'s account sheet comes back as the account sheet', () => {
    store().recordShellReturn('account')
    render(React.createElement(SettingsRoot)).unmount()
    expect(store().shellSheet).toBe('account')
  })

  it('Settings opened any other way (the rail button) gives nothing back', () => {
    render(React.createElement(SettingsRoot)).unmount()
    expect(store().shellSheet).toBeNull()
  })

  it('a page pushed over the root does not take the return: popping it leaves the sheet shut, popping the root reopens it', () => {
    store().recordShellReturn('full')
    const root = render(React.createElement(SettingsRoot))
    const page = render(React.createElement(SettingsRoot))
    page.unmount()
    expect(store().shellSheet).toBeNull()
    root.unmount()
    expect(store().shellSheet).toBe('full')
  })

  it('navigating to another app clears it: nothing reopens afterwards', () => {
    store().recordShellReturn('full')
    const screen = render(React.createElement(SettingsRoot))
    store().open({ appId: 'series' })
    expect(store().shellReturn).toBeNull()
    screen.unmount()
    expect(store().shellSheet).toBeNull()
  })

  it('a screen pushed over Settings (another route) forgets it; a page of Settings itself does not', () => {
    store().recordShellReturn('full')
    render(React.createElement(SettingsRoot))
    setTestPathname('/general-settings')
    act(() => setTestFocused(false))
    expect(store().shellReturn).not.toBeNull()
    act(() => setTestFocused(true))
    setTestPathname('/add-server')
    act(() => setTestFocused(false))
    expect(store().shellReturn).toBeNull()
  })

  it('the pure rule: only a route that is not Settings forgets', () => {
    expect(blurForgetsShellReturn('/general-settings')).toBe(false)
    expect(blurForgetsShellReturn('/add-server')).toBe(true)
  })
})
