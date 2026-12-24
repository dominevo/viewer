/**
 * @vitest-environment jsdom
 *
 * `useKitKeepKeys` (host API 28, planning#1522): a surface that is on screen and says it is active
 * keeps key combinations the desktop window's menu would take. The shell holds ONE list, so the kit
 * declares the union of every live caller, and gives the keys back when the last one stops: on
 * unmount, when it says it is not active, when its frame is hidden, when the application goes to the
 * background and when the bundle crashes. Everywhere else the hook is quiet and says `supported: false`.
 */
import { act, cleanup, render, renderHook } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { emitAppState, setTestAppState } from '../../testing/app-state-control.js'
import { KitFrameContext } from '../kit-frame.js'
import { useKitKeepKeys, type KitKeptKeys } from '../kit-keep-keys.js'
import { KIT_KEEPABLE_KEYS, keepableKeys } from '../kit-keep-keys-model.js'

const GLOBAL = 'dominevoDesktop'
const base = { prepareHub: () => undefined, openAuthSession: () => undefined, shellVersion: '1.0.0' }

type HoldKeys = (keys: readonly string[]) => Promise<unknown>

/** A shell that accepts what it is asked, as the window does on Windows and Linux while it has the keyboard. */
const accepting: HoldKeys = (keys) => Promise.resolve([...keys])

function installShell(bridgeApi: number, answer: HoldKeys = accepting): ReturnType<typeof vi.fn<HoldKeys>> {
  const holdKeys = vi.fn(answer)
  Reflect.set(window, GLOBAL, { ...base, bridgeApi, holdKeys })
  return holdKeys
}

/** The lists the shell was handed, in order. */
function declared(holdKeys: ReturnType<typeof vi.fn<HoldKeys>>): string[][] {
  return holdKeys.mock.calls.map(([keys]) => [...keys])
}

type Wrapper = (props: { readonly children: React.ReactNode }) => React.JSX.Element

function inFrame(visible: boolean): Wrapper {
  return function Frame({ children }) {
    return React.createElement(KitFrameContext.Provider, { value: { appId: 'terminal', visible } }, children)
  }
}

const settle = (): Promise<void> => act(async () => { await Promise.resolve() })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setTestAppState('active')
  Reflect.deleteProperty(window, GLOBAL)
})

describe('what an app may keep', () => {
  it('is Ctrl plus a letter from the shell\'s list, and never the quit key', () => {
    expect(KIT_KEEPABLE_KEYS).toEqual(['ctrl+a', 'ctrl+c', 'ctrl+m', 'ctrl+r', 'ctrl+v', 'ctrl+w', 'ctrl+x', 'ctrl+y', 'ctrl+z'])
    expect(KIT_KEEPABLE_KEYS).not.toContain('ctrl+q')
  })

  it('drops anything else a bundle hands over: another key, a modifier, a value that is not a list', () => {
    expect(keepableKeys(['ctrl+w', 'ctrl+q', 'alt+f4', 'ctrl+shift+r', 'f11', 7, null, 'ctrl+r', 'ctrl+w'])).toEqual(['ctrl+r', 'ctrl+w'])
    expect(keepableKeys('ctrl+r')).toEqual([])
    expect(keepableKeys(undefined)).toEqual([])
  })
})

describe('useKitKeepKeys in a desktop shell with bridge API 4', () => {
  it('declares the keys while the surface is active, and reports what the shell accepted', async () => {
    const holdKeys = installShell(4)
    const view = renderHook(() => useKitKeepKeys(['ctrl+w', 'ctrl+r'], true), { wrapper: inFrame(true) })
    expect(declared(holdKeys)).toEqual([['ctrl+r', 'ctrl+w']])
    expect(view.result.current).toEqual({ supported: true, held: [] })
    await settle()
    expect(view.result.current).toEqual({ supported: true, held: ['ctrl+r', 'ctrl+w'] })
  })

  it('declares nothing until the surface says it is active, and releases when it stops', async () => {
    const holdKeys = installShell(4)
    const view = renderHook(({ active }: { active: boolean }) => useKitKeepKeys(['ctrl+r'], active), {
      wrapper: inFrame(true),
      initialProps: { active: false },
    })
    expect(holdKeys).not.toHaveBeenCalled()
    expect(view.result.current).toEqual({ supported: true, held: [] })
    view.rerender({ active: true })
    await settle()
    expect(view.result.current.held).toEqual(['ctrl+r'])
    view.rerender({ active: false })
    expect(declared(holdKeys)).toEqual([['ctrl+r'], []])
    expect(view.result.current.held).toEqual([])
  })

  it('does not release and declare again because the caller hands a new list with the same keys', async () => {
    const holdKeys = installShell(4)
    const view = renderHook(() => useKitKeepKeys(['ctrl+r', 'ctrl+w'], true), { wrapper: inFrame(true) })
    view.rerender()
    view.rerender()
    await settle()
    expect(declared(holdKeys)).toEqual([['ctrl+r', 'ctrl+w']])
  })

  it('releases on unmount', async () => {
    const holdKeys = installShell(4)
    const view = renderHook(() => useKitKeepKeys(['ctrl+w'], true), { wrapper: inFrame(true) })
    await settle()
    view.unmount()
    expect(declared(holdKeys)).toEqual([['ctrl+w'], []])
  })

  it('never declares from a frame that is not on screen, and releases when the frame is hidden', async () => {
    const holdKeys = installShell(4)
    let visible = false
    const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
      React.createElement(KitFrameContext.Provider, { value: { appId: 'terminal', visible } }, children)
    const view = renderHook(() => useKitKeepKeys(['ctrl+w'], true), { wrapper })
    expect(holdKeys).not.toHaveBeenCalled()
    expect(view.result.current.held).toEqual([])
    visible = true
    view.rerender()
    await settle()
    expect(view.result.current.held).toEqual(['ctrl+w'])
    visible = false
    view.rerender()
    expect(declared(holdKeys)).toEqual([['ctrl+w'], []])
    expect(view.result.current.held).toEqual([])
  })

  it('releases when the application goes to the background, and declares again when it is back', async () => {
    const holdKeys = installShell(4)
    renderHook(() => useKitKeepKeys(['ctrl+w'], true), { wrapper: inFrame(true) })
    act(() => emitAppState('background'))
    expect(declared(holdKeys)).toEqual([['ctrl+w'], []])
    act(() => emitAppState('active'))
    expect(declared(holdKeys)).toEqual([['ctrl+w'], [], ['ctrl+w']])
  })

  it('releases when the bundle crashes under an error boundary', async () => {
    const holdKeys = installShell(4)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    class Boundary extends React.Component<{ readonly children: React.ReactNode }, { failed: boolean }> {
      state = { failed: false }
      static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true }
      }
      render(): React.ReactNode {
        return this.state.failed ? null : this.props.children
      }
    }
    function Terminal({ broken }: { readonly broken: boolean }): null {
      useKitKeepKeys(['ctrl+r'], true)
      if (broken) throw new Error('the bundle failed')
      return null
    }
    const tree = (broken: boolean): React.JSX.Element =>
      React.createElement(Boundary, null, React.createElement(Terminal, { broken }))
    const view = render(tree(false))
    await settle()
    view.rerender(tree(true))
    expect(declared(holdKeys)).toEqual([['ctrl+r'], []])
  })

  it('keeps the union of several callers: one leaving does not release the other', async () => {
    const holdKeys = installShell(4)
    const first = renderHook(() => useKitKeepKeys(['ctrl+r'], true), { wrapper: inFrame(true) })
    const second = renderHook(() => useKitKeepKeys(['ctrl+w', 'ctrl+r'], true), { wrapper: inFrame(true) })
    await settle()
    expect(first.result.current.held).toEqual(['ctrl+r'])
    expect(second.result.current.held).toEqual(['ctrl+r', 'ctrl+w'])
    second.unmount()
    await settle()
    expect(declared(holdKeys)).toEqual([['ctrl+r'], ['ctrl+r', 'ctrl+w'], ['ctrl+r']])
    expect(first.result.current.held).toEqual(['ctrl+r'])
    first.unmount()
    expect(declared(holdKeys).at(-1)).toEqual([])
  })

  it('a second caller with the same keys costs no call, and its leaving releases nothing', async () => {
    const holdKeys = installShell(4)
    renderHook(() => useKitKeepKeys(['ctrl+r'], true), { wrapper: inFrame(true) })
    const second = renderHook(() => useKitKeepKeys(['ctrl+r'], true), { wrapper: inFrame(true) })
    second.unmount()
    expect(declared(holdKeys)).toEqual([['ctrl+r']])
  })

  it('never hands the shell a key that is not the kit\'s to offer', async () => {
    const holdKeys = installShell(4)
    // A bundle is plain JS: the types do not stop it.
    const untyped = (keys: readonly string[]): KitKeptKeys => Reflect.apply(useKitKeepKeys, undefined, [keys, true])
    const view = renderHook(() => untyped(['ctrl+q', 'alt+f4', 'ctrl+w']), { wrapper: inFrame(true) })
    await settle()
    expect(declared(holdKeys)).toEqual([['ctrl+w']])
    expect(view.result.current.held).toEqual(['ctrl+w'])
    cleanup()
    holdKeys.mockClear()
    renderHook(() => untyped(['ctrl+q']), { wrapper: inFrame(true) })
    expect(holdKeys).not.toHaveBeenCalled()
  })

  it('reports nothing held where the shell accepts nothing (macOS, or a window without the keyboard)', async () => {
    const holdKeys = installShell(4, () => Promise.resolve([]))
    const view = renderHook(() => useKitKeepKeys(['ctrl+r'], true), { wrapper: inFrame(true) })
    await settle()
    expect(holdKeys).toHaveBeenCalledTimes(1)
    expect(view.result.current).toEqual({ supported: true, held: [] })
  })

  it('reads the shell\'s answer as untrusted: only keys it asked for count, and a failed call holds nothing', async () => {
    installShell(4, () => Promise.resolve(['ctrl+r', 'ctrl+c', 'nonsense', 3]))
    const view = renderHook(() => useKitKeepKeys(['ctrl+r', 'ctrl+w'], true), { wrapper: inFrame(true) })
    await settle()
    expect(view.result.current.held).toEqual(['ctrl+r'])
    cleanup()
    installShell(4, () => Promise.reject(new Error('no answer')))
    const failed = renderHook(() => useKitKeepKeys(['ctrl+r'], true), { wrapper: inFrame(true) })
    await settle()
    expect(failed.result.current).toEqual({ supported: true, held: [] })
  })

  it('an answer that arrives after a release does not bring the keys back', async () => {
    let answer: (keys: unknown) => void = () => undefined
    installShell(4, (keys) => (keys.length === 0 ? Promise.resolve([]) : new Promise((resolve) => { answer = resolve })))
    const view = renderHook(({ active }: { active: boolean }) => useKitKeepKeys(['ctrl+r'], active), {
      wrapper: inFrame(true),
      initialProps: { active: true },
    })
    view.rerender({ active: false })
    await act(async () => {
      answer(['ctrl+r'])
      await Promise.resolve()
    })
    view.rerender({ active: true })
    expect(view.result.current.held).toEqual([])
  })

  it('declares again when the window gets the keyboard back, because the shell dropped the hold when it lost it', async () => {
    const holdKeys = installShell(4)
    const view = renderHook(() => useKitKeepKeys(['ctrl+w'], true), { wrapper: inFrame(true) })
    await settle()
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    act(() => { window.dispatchEvent(new Event('blur')) })
    expect(view.result.current.held).toEqual([])
    act(() => { window.dispatchEvent(new Event('focus')) })
    await settle()
    expect(declared(holdKeys)).toEqual([['ctrl+w'], ['ctrl+w']])
    expect(view.result.current.held).toEqual(['ctrl+w'])
  })

  it('keeps its answer when the keyboard only moves into a frame of the page (the terminal itself)', async () => {
    installShell(4)
    const view = renderHook(() => useKitKeepKeys(['ctrl+w'], true), { wrapper: inFrame(true) })
    await settle()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    act(() => { window.dispatchEvent(new Event('blur')) })
    expect(view.result.current.held).toEqual(['ctrl+w'])
  })

  it('does not call the shell on a focus change while nobody keeps a key', () => {
    const holdKeys = installShell(4)
    renderHook(() => useKitKeepKeys(['ctrl+w'], false), { wrapper: inFrame(true) })
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(holdKeys).not.toHaveBeenCalled()
  })
})

describe('useKitKeepKeys where keys cannot be kept', () => {
  const quiet = (): KitKeptKeys =>
    renderHook(() => useKitKeepKeys(['ctrl+r', 'ctrl+w'], true), { wrapper: inFrame(true) }).result.current

  it('is a quiet no-op in a plain browser and on a phone: no shell', () => {
    expect(quiet()).toEqual({ supported: false, held: [] })
  })

  it('is a quiet no-op in a desktop shell older than bridge API 4, even one that has a method of that name', () => {
    const holdKeys = installShell(3)
    expect(quiet()).toEqual({ supported: false, held: [] })
    expect(holdKeys).not.toHaveBeenCalled()
  })

  it('is a quiet no-op in a shell that says API 4 and has no such method', () => {
    Reflect.set(window, GLOBAL, { ...base, bridgeApi: 4 })
    expect(quiet()).toEqual({ supported: false, held: [] })
  })
})
