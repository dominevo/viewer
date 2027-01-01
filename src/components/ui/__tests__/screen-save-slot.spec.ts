/**
 * @vitest-environment jsdom
 *
 * The screen scroller's fixed Save / Discard slot and keyboard room (planning#1801): a bar drawn anywhere
 * inside a `KitScreenScroll` moves under it by itself, the content ends above it and above the LARGER of the
 * bottom bar and the keyboard, and the scroller's own props keep doing what they did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { cloneElement, createElement as h, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Dimensions, Keyboard, Pressable, Text, TextInput, View, type KeyboardEvent, type LayoutChangeEvent } from 'react-native'

import { BottomNavInsetProvider } from '../../../navigation/bottom-nav-inset.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { combineSaveEntries, type SaveEntry } from '../save-slot-model.js'
import { screenScrollContentStyle, splitScrollStyle } from '../kit-screen-scroll-model.js'
import { KitScreenScroll } from '../KitScreenScroll.js'
import { SaveDiscardBar } from '../SaveDiscardBar.js'
import { SheetModal } from '../SheetModal.js'

type Listener = (event: KeyboardEvent) => void
let listeners: Map<string, Listener[]>
let frameBottom = 800
let rerenderMounted: () => void = () => undefined

const keyboardEvent = (screenY: number, height: number): KeyboardEvent => ({
  duration: 0,
  easing: 'keyboard',
  endCoordinates: { screenX: 0, screenY, width: 390, height },
  startCoordinates: { screenX: 0, screenY: 800, width: 390, height: 0 },
  isEventFromThisApp: true,
})
const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
  act(() => rerenderMounted())
}
const emit = async (name: string, event: KeyboardEvent): Promise<void> => {
  act(() => {
    for (const listener of listeners.get(name) ?? []) listener(event)
  })
  await settle()
}
function mount(element: React.ReactElement): void {
  const wrap = (child: React.ReactElement): React.ReactElement => h(ThemeProvider, null, child)
  const { rerender } = render(wrap(element))
  rerenderMounted = () => rerender(wrap(cloneElement(element)))
}

beforeEach(() => {
  listeners = new Map()
  frameBottom = 800
  const subscription = Keyboard.addListener('keyboardDidShow', () => undefined)
  vi.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    listeners.set(name, [...(listeners.get(name) ?? []), listener])
    return subscription
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ x: 0, y: 0, top: 0, left: 0, width: 390, height: frameBottom, right: 390, bottom: frameBottom, toJSON: () => ({}) }),
  )
  vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 800, scale: 3, fontScale: 1 })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setTestPlatform('ios')
})

const body = (): HTMLElement => screen.getByTestId('body')
const contentPadding = (): string => body().parentElement?.style.paddingBottom ?? ''
const scroller = (children: React.ReactNode, props: object = {}): React.ReactElement =>
  h(KitScreenScroll, { testID: 'scroll', contentContainerStyle: { padding: 16 }, ...props }, h(View, { testID: 'body' }, children))
const bar = (over: Partial<React.ComponentProps<typeof SaveDiscardBar>> = {}): React.ReactElement =>
  h(SaveDiscardBar, { onSave: () => undefined, onDiscard: () => undefined, message: 'pending', testID: 'bar', ...over })
const layoutSlot = (height: number): void => deliverLayoutTo(screen.getByTestId('screen-save-slot'), { width: 390, height })

describe('the fixed Save / Discard slot', () => {
  it('a SaveDiscardBar inside a screen scroller is drawn under it, not in its content', () => {
    mount(scroller(bar()))
    expect(within(screen.getByTestId('screen-save-slot')).getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(within(screen.getByTestId('scroll')).queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('stays where it is with no screen scroller around it', () => {
    mount(h(View, { testID: 'body' }, bar()))
    expect(within(body()).getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(screen.queryByTestId('screen-save-slot')).toBeNull()
  })

  it('stays where it is in a sheet, even one with its own screen scroller', () => {
    mount(scroller(h(SheetModal, { visible: true, onClose: () => undefined, backdropLabel: 'close', children: h(KitScreenScroll, { testID: 'inner' }, bar()) })))
    expect(within(screen.getByTestId('inner')).getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(screen.queryByTestId('screen-save-slot')).toBeNull()
  })

  it('leaves no slot behind when the bar goes, and withdraws it with its form', () => {
    let toggle: (on: boolean) => void = () => undefined
    function Form(): React.ReactElement {
      const [on, setOn] = useState(true)
      toggle = setOn
      return h(View, null, on ? bar() : null)
    }
    mount(scroller(h(Form)))
    layoutSlot(70)
    expect(contentPadding()).toBe('86px')
    act(() => toggle(false))
    expect(screen.queryByTestId('screen-save-slot')).toBeNull()
    expect(contentPadding()).toBe('16px')
  })

  it('calls the latest callbacks, not the ones of the first render', async () => {
    const said: number[] = []
    function Form(): React.ReactElement {
      const [count, setCount] = useState(0)
      return h(View, null, h(Pressable, { testID: 'more', onPress: () => setCount((n) => n + 1) }, h(Text, null, 'more')), bar({ onSave: () => said.push(count) }))
    }
    mount(scroller(h(Form)))
    fireEvent.click(screen.getByTestId('more'))
    fireEvent.click(screen.getByTestId('more'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()
    expect(said).toEqual([2])
  })

  it('two bars share one: Save acts on every dirty one', async () => {
    const saved: string[] = []
    mount(scroller([h(View, { key: 'a' }, bar({ onSave: () => saved.push('a') })), h(View, { key: 'b' }, bar({ onSave: () => saved.push('b') })), h(View, { key: 'c' }, bar({ dirty: false, onSave: () => saved.push('c') }))]))
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await settle()
    expect(saved).toEqual(['a', 'b'])
  })

  it('a bar in a hidden part of the page is not offered until that part shows', () => {
    setTestPlatform('web')
    mount(scroller(h(View, { testID: 'part' }, bar())))
    const probe = within(screen.getByTestId('part')).getByTestId('save-slot-probe')
    deliverLayoutTo(probe, { width: 0, height: 0 })
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    deliverLayoutTo(probe, { width: 390, height: 0 })
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
  })

  // A device sends no layout event to what sits under a box that turned `display: 'none'`; it still answers a
  // measure with no width. The scroller asks again when its content changes size.
  it('on a device, is withdrawn and offered again by what a measure says after the content changes', async () => {
    mount(scroller(bar()))
    let width = 390
    Object.defineProperty(screen.getByTestId('save-slot-probe'), 'offsetWidth', { configurable: true, get: () => width })
    const contentChanged = async (height: number): Promise<void> => {
      deliverLayoutTo(body().parentElement ?? document.body, { width: 390, height })
      await settle()
    }

    width = 0
    await contentChanged(300)
    expect(screen.queryByTestId('screen-save-slot')).toBeNull()

    width = 390
    await contentChanged(900)
    expect(screen.queryByTestId('screen-save-slot')).not.toBeNull()
  })
})

describe('a form hidden under `display: none` on a device', () => {
  const probeOf = (part: string): HTMLElement => within(screen.getByTestId(part)).getByTestId('save-slot-probe')
  const hide = (probe: HTMLElement): void => {
    Object.defineProperty(probe, 'offsetWidth', { configurable: true, get: () => 0 })
  }
  const parts = (said: string[]): React.ReactNode =>
    ['a', 'b'].map((id) => h(View, { key: id, testID: id }, bar({ onSave: () => said.push(`save:${id}`), onDiscard: () => said.push(`discard:${id}`) })))
  /** Replaces the probe's measure with one the test answers by hand. */
  const holdMeasure = (probe: HTMLElement): ((width: number) => void)[] => {
    const asked: ((width: number) => void)[] = []
    Object.assign(probe, { measure: (answer: (x: number, y: number, width: number) => void) => asked.push((width) => answer(0, 0, width)) })
    return asked
  }
  const wait = async (ms: number): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })
  }

  it('is withdrawn when the form renders again, with the content the same height', async () => {
    function Form(): React.ReactElement {
      const [count, setCount] = useState(0)
      return h(View, { testID: 'part' }, h(Pressable, { testID: 'more', onPress: () => setCount(count + 1) }, h(Text, null, 'more')), bar())
    }
    mount(scroller(h(Form)))
    await settle()
    hide(probeOf('part'))
    fireEvent.click(screen.getByTestId('more'))
    await settle()
    expect(screen.queryByTestId('screen-save-slot')).toBeNull()
  })

  it.each(['Save', 'Discard'])('%s asks again at the press and leaves the hidden form alone', async (name) => {
    const said: string[] = []
    mount(scroller(parts(said)))
    await settle()
    hide(probeOf('b'))
    fireEvent.click(screen.getByRole('button', { name }))
    await settle()
    expect(said).toEqual([`${name.toLowerCase()}:a`])
  })

  it('acts once on an answer that comes after the press, however often it was pressed', async () => {
    const said: string[] = []
    mount(scroller(parts(said)))
    await settle()
    const asked = holdMeasure(probeOf('a'))
    hide(probeOf('b'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(said).toEqual([])
    act(() => asked[0]?.(390))
    expect(said).toEqual(['save:a'])
    await wait(300)
    expect(said).toEqual(['save:a'])
  })

  it('still acts, once, when the measure never answers, and a late answer adds nothing', async () => {
    const said: string[] = []
    mount(scroller(h(View, { testID: 'a' }, bar({ onSave: () => said.push('save') }))))
    await settle()
    const asked = holdMeasure(probeOf('a'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await wait(300)
    expect(said).toEqual(['save'])
    act(() => asked[0]?.(390))
    expect(said).toEqual(['save'])
  })

  it('takes no width from the box around it, so a bar in one that shrinks to its content is still offered', () => {
    mount(scroller(h(View, { testID: 'a', style: { alignItems: 'center' } }, bar())))
    const style = getComputedStyle(probeOf('a'))
    expect(style.width).toBe('1px')
    expect(style.right).not.toBe('0px')
  })
})

describe('a scroller that moves', () => {
  const box = (): HTMLElement => screen.getByTestId('scroll').parentElement ?? document.body

  it('tells the caller where its box is among its neighbours', () => {
    const said = vi.fn()
    mount(scroller(null, { onLayout: (event: LayoutChangeEvent) => said(event.nativeEvent.layout.y) }))
    deliverLayoutTo(box(), { width: 390, height: 600, y: 40 })
    expect(said).toHaveBeenLastCalledWith(40)
  })

  it('measures the keyboard overlap again', async () => {
    // What a device has and the web stub lacks: no field has the focus here.
    Object.assign(TextInput.State, { currentlyFocusedInput: () => null })
    frameBottom = 500
    mount(scroller(null))
    await settle()
    await emit('keyboardWillChangeFrame', keyboardEvent(500, 300))
    expect(contentPadding()).toBe('16px')
    frameBottom = 800
    deliverLayoutTo(box(), { width: 390, height: 800, y: 40 })
    await settle()
    expect(contentPadding()).toBe('316px')
  })
})

describe('the room under the content', () => {
  it('is the bar plus the LARGER of the bottom bar and the keyboard, never their sum', async () => {
    mount(h(BottomNavInsetProvider, { inset: 72, children: scroller(bar()) }))
    await settle()
    layoutSlot(70)
    expect(contentPadding()).toBe(`${String(16 + 70 + 72)}px`)
    await emit('keyboardWillChangeFrame', keyboardEvent(500, 300))
    expect(contentPadding()).toBe(`${String(16 + 70 + 300)}px`)
    expect(screen.getByTestId('screen-save-dock').style.bottom).toBe('300px')
    await emit('keyboardWillHide', keyboardEvent(900, 300))
    expect(contentPadding()).toBe(`${String(16 + 70 + 72)}px`)
    expect(screen.getByTestId('screen-save-dock').style.bottom).toBe('72px')
  })

  it('gains the keyboard with no bar at all', async () => {
    mount(scroller(null))
    await settle()
    await emit('keyboardWillChangeFrame', keyboardEvent(500, 300))
    expect(contentPadding()).toBe('316px')
  })

  it('does not add the keyboard to content iOS already insets for it, while the bar still rises', async () => {
    mount(scroller(bar(), { automaticallyAdjustKeyboardInsets: true }))
    await settle()
    layoutSlot(70)
    await emit('keyboardWillChangeFrame', keyboardEvent(500, 300))
    expect(contentPadding()).toBe('86px')
    expect(screen.getByTestId('screen-save-dock').style.bottom).toBe('300px')
  })

  it('is not padded for a keyboard under a frame that already ends above it', async () => {
    frameBottom = 500
    mount(scroller(null))
    await settle()
    await emit('keyboardWillChangeFrame', keyboardEvent(500, 300))
    expect(contentPadding()).toBe('16px')
  })

  it('is the model: base, bar, and the larger of inset and overlap', () => {
    expect(screenScrollContentStyle({ padding: 16 }, 72, { overlap: 300, bar: 70 }).paddingBottom).toBe(386)
    expect(screenScrollContentStyle({ padding: 16 }, 72, { overlap: 10, bar: 0 }).paddingBottom).toBe(88)
    expect(screenScrollContentStyle({ padding: 16 }, 72, { overlap: 300, bar: 0, nativeKeyboard: true }).paddingBottom).toBe(16)
  })
})

describe('the scroller keeps its own props', () => {
  it('pins the sticky child alone, not the whole content, and still offers the bar', () => {
    mount(
      h(KitScreenScroll, { testID: 'scroll', stickyHeaderIndices: [0] }, h(View, { testID: 'head' }, bar({ onSave: () => undefined })), h(View, { testID: 'rest' }, bar())),
    )
    const content = screen.getByTestId('scroll').firstElementChild
    expect(content?.children).toHaveLength(2)
    expect(content?.children[0]?.contains(screen.getByTestId('rest'))).toBe(false)
    expect(within(screen.getByTestId('screen-save-slot')).getAllByRole('button', { name: 'Save' })).toHaveLength(1)
    expect(within(screen.getByTestId('scroll')).queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('puts the layout style on the box around and the look on the scroll view', () => {
    expect(splitScrollStyle({ flex: 2, marginTop: 4, backgroundColor: 'red', padding: 3 })).toEqual({ outer: { flex: 2, marginTop: 4 }, inner: { backgroundColor: 'red', padding: 3 } })
  })

  it('forwards ref and onScroll, and leaves a horizontal one as a bare scroll view', () => {
    const held: unknown[] = []
    const onScroll = vi.fn()
    mount(h(View, null, h(KitScreenScroll, { testID: 'down', ref: (v: unknown) => { held.push(v) }, onScroll }), h(KitScreenScroll, { testID: 'across', horizontal: true }, bar())))
    fireEvent.scroll(screen.getByTestId('down'))
    expect(onScroll).toHaveBeenCalled()
    expect(held.filter(Boolean).length).toBeGreaterThan(0)
    expect(within(screen.getByTestId('across')).getByRole('button', { name: 'Save' })).toBeTruthy()
  })
})

describe('combineSaveEntries', () => {
  const entry = (over: Partial<SaveEntry>): SaveEntry => ({ pending: 1, dirty: true, saving: false, invalid: false, ...over })
  it('is nothing with no entry, and sums the counts', () => {
    expect(combineSaveEntries([])).toBeNull()
    expect(combineSaveEntries([entry({ pending: 2 }), entry({ pending: 3 })])).toMatchObject({ pending: 5, dirty: true })
  })
  it('one invalid field rests Save for all', () => {
    expect(combineSaveEntries([entry({}), entry({ pending: 0, invalid: true })])).toMatchObject({ invalid: true, dirty: true })
  })
})
