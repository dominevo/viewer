/**
 * @vitest-environment jsdom
 *
 * `SelectionBar` in the tree (host API 33): one button or equal tiles, the states of an action, the room it reserves for
 * the page under it with and without a section bar, and a page that stays mounted when the bar comes and goes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Text } from 'react-native'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { BottomNavInsetProvider, useBottomNavInset } from '../../../navigation/bottom-nav-inset.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { SelectionBar, type SelectionBarAction, type SelectionBarProps } from '../SelectionBar.js'
import { SELECTION_BAR_MIN_HEIGHT, selectionBarPlace } from '../selection-bar-model.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const press = vi.fn()
const mounted = vi.fn()
const act = (id: string, over: Partial<SelectionBarAction> = {}): SelectionBarAction => ({ id, label: id.toUpperCase(), icon: 'trash', onPress: () => press(id), ...over })

function Page(): React.JSX.Element {
  const inset = useBottomNavInset()
  React.useEffect(() => {
    mounted()
  }, [])
  return React.createElement(Text, { testID: 'inset' }, String(inset))
}
const tree = (props: Partial<SelectionBarProps>, base: number): React.ReactElement =>
  React.createElement(ThemeProvider, null, React.createElement(BottomNavInsetProvider, { inset: base, children: React.createElement(SelectionBar, { actions: [act('delete')], testID: 'bar', children: React.createElement(Page), ...props }) }))
const inset = (): number => Number(screen.getByTestId('inset').textContent)

beforeEach(() => {
  press.mockClear()
  mounted.mockClear()
  setTestViewport({ width: 390, height: 844 })
})
afterEach(cleanup)

describe('SelectionBar', () => {
  it('draws the actions and the note, and runs the pressed one', () => {
    render(tree({ actions: ['a', 'b', 'c', 'd'].map((id) => act(id)), note: 'Files stay.' }, 72))
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(screen.getByText('Files stay.')).toBeTruthy()
    fireEvent.click(screen.getByTestId('bar-c'))
    expect(press.mock.calls).toEqual([['c']])
  })

  it('a disabled and a busy action refuse the press and say so', () => {
    render(tree({ actions: [act('a', { disabled: true }), act('b', { busy: true })] }, 72))
    fireEvent.click(screen.getByTestId('bar-a'))
    fireEvent.click(screen.getByTestId('bar-b'))
    expect(press).not.toHaveBeenCalled()
    expect(screen.getByTestId('bar-a').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByTestId('bar-b').getAttribute('aria-busy')).toBe('true')
    expect(screen.getAllByRole('progressbar')).toHaveLength(1)
  })

  it('the soft look draws an icon over each word with the same presses, states and room, a single action included', () => {
    const view = render(tree({ look: 'soft', actions: [act('a'), act('b', { disabled: true }), act('c', { busy: true }), act('d', { destructive: true })] }, 72))
    expect(screen.getAllByRole('button')).toHaveLength(4)
    for (const id of ['a', 'b', 'c', 'd']) fireEvent.click(screen.getByTestId(`bar-${id}`))
    expect(press.mock.calls).toEqual([['a'], ['d']])
    expect(screen.getByTestId('bar-b').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByTestId('bar-c').getAttribute('aria-busy')).toBe('true')
    expect(screen.getByText('D')).toBeTruthy()
    expect(inset()).toBeGreaterThanOrEqual(72 + SELECTION_BAR_MIN_HEIGHT)
    view.rerender(tree({ look: 'soft', actions: [act('a')] }, 72))
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByText('A')).toBeTruthy()
  })

  it('refuses a fifth action in development', () => {
    expect(() => render(tree({ actions: ['a', 'b', 'c', 'd', 'e'].map((id) => act(id)) }, 72))).toThrow(/at most 4/)
  })

  it('with no action at all is not visible: no panel, no room taken', () => {
    render(tree({ actions: [], note: 'Files stay.' }, 72))
    expect(screen.queryByTestId('bar')).toBeNull()
    expect(inset()).toBe(72)
  })

  it('reserves its own room on top of the section bar, and gives it back', () => {
    const view = render(tree({}, 72))
    expect(inset()).toBeGreaterThanOrEqual(72 + SELECTION_BAR_MIN_HEIGHT)
    view.rerender(tree({ visible: false }, 72))
    expect(inset()).toBe(72)
    expect(screen.queryByTestId('bar')).toBeNull()
    // The page is the same one: a list keeps its scroll position.
    expect(mounted).toHaveBeenCalledTimes(1)
  })

  it('reserves room with no section bar too', () => {
    render(tree({}, 0))
    expect(inset()).toBeGreaterThanOrEqual(SELECTION_BAR_MIN_HEIGHT)
  })
})

describe('selectionBarPlace', () => {
  it('floats above the section bar, or above the safe area when there is none', () => {
    const withBar = selectionBarPlace({ navInset: 86, safeBottom: 34, height: 80, windowWidth: 390 })
    expect(withBar.bottom).toBeGreaterThan(86)
    expect(withBar.reserved).toBeGreaterThan(withBar.bottom + 80)
    const alone = selectionBarPlace({ navInset: 0, safeBottom: 34, height: 80, windowWidth: 390 })
    expect(alone.bottom).toBeGreaterThan(34)
    expect(alone.wide).toBe(false)
    expect(selectionBarPlace({ navInset: 72, safeBottom: 0, height: 80, windowWidth: 1440 }).wide).toBe(true)
  })
})
