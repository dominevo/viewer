/**
 * @vitest-environment jsdom
 *
 * `SettingsFrame` and `useSettingsDraft` (host API 39, planning#1801): a fixed tab header, one scroller per
 * opened tab kept mounted, one Save / Discard bar for the visible tab, and a dot on a tab with a draft.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React, { createElement as h, useState, useEffect } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Text, TextInput, View } from 'react-native'

import { ThemeProvider } from '../../theme/theme-provider.js'
import '../../app/i18n.js'
import { SettingsFrame, useSettingsDraft, type SettingsFrameTab } from '../settings-frame.js'
import { selectedTab, openedTabs } from '../settings-frame-model.js'

afterEach(cleanup)

const saved: string[] = []
function Form({ name, initial = '' }: { readonly name: string; readonly initial?: string }): React.ReactElement {
  const [text, setText] = useState(initial)
  const taken = useSettingsDraft({ pending: text === '' ? 0 : 1, onSave: () => saved.push(`${name}:${text}`), onDiscard: () => setText('') })
  return h(View, null, h(TextInput, { accessibilityLabel: name, value: text, onChangeText: setText }), h(Text, null, taken ? 'framed' : 'alone'))
}
const tab = (id: string, render: () => React.ReactElement): SettingsFrameTab => ({ id, label: id.toUpperCase(), render })
const two = [tab('a', () => h(Form, { name: 'alpha' })), tab('b', () => h(Form, { name: 'beta' }))]
const mount = (element: React.ReactElement) => render(h(ThemeProvider, null, element))
const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const press = (id: string): void => {
  fireEvent.click(screen.getByTestId(`settings-frame-tabs-${id}`))
}
const panel = (id: string): HTMLElement => screen.getByTestId(`settings-tab-${id}`)

describe('SettingsFrame', () => {
  it('draws no header for one tab, and none for children', () => {
    mount(h(SettingsFrame, { tabs: [two[0] as SettingsFrameTab] }))
    expect(screen.queryByRole('tablist')).toBeNull()
    cleanup()
    mount(h(SettingsFrame, null, h(Text, null, 'just this')))
    expect(screen.getByText('just this')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('mounts a tab when first opened and keeps it, hidden from touch and from a screen reader', () => {
    mount(h(SettingsFrame, { tabs: two }))
    expect(screen.queryByLabelText('beta')).toBeNull()
    type('alpha', 'one')
    press('b')
    expect(panel('a').getAttribute('aria-hidden')).toBe('true')
    expect(getComputedStyle(panel('a')).pointerEvents).toBe('none')
    expect(panel('b').getAttribute('aria-hidden')).not.toBe('true')
    press('a')
    expect((screen.getByLabelText('alpha') as HTMLInputElement).value).toBe('one')
  })

  it('shows the bar of the visible tab only, and marks a tab with a draft with a dot that is said', () => {
    saved.length = 0
    mount(h(SettingsFrame, { tabs: two }))
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    type('alpha', 'one')
    expect(within(panel('a')).getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'A, unsaved changes' })).toBeTruthy()
    press('b')
    expect(within(panel('b')).queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.getByTestId('settings-frame-tabs-a-dot')).toBeTruthy()
    type('beta', 'two')
    fireEvent.click(within(panel('b')).getByRole('button', { name: 'Save' }))
    expect(saved).toEqual(['beta:two'])
    press('a')
    fireEvent.click(within(panel('a')).getByRole('button', { name: 'Discard' }))
    expect(screen.queryByTestId('settings-frame-tabs-a-dot')).toBeNull()
  })

  it('says how many changes wait across the forms of one tab, and saves them all', () => {
    saved.length = 0
    mount(h(SettingsFrame, null, h(Form, { name: 'one', initial: '1' }), h(Form, { name: 'two', initial: '2' })))
    expect(screen.getAllByText('framed')).toHaveLength(2)
    expect(screen.getByText('2 changes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(saved).toEqual(['one:1', 'two:2'])
  })

  it('drops a tab that stops being offered, with its draft and its dot', () => {
    let offer: (tabs: readonly SettingsFrameTab[]) => void = () => undefined
    function App(): React.ReactElement {
      const [tabs, setTabs] = useState<readonly SettingsFrameTab[]>([...two, tab('c', () => h(Text, null, 'c'))])
      useEffect(() => {
        offer = setTabs
      }, [])
      return h(SettingsFrame, { tabs })
    }
    mount(h(App))
    press('b')
    type('beta', 'two')
    act(() => offer([two[0] as SettingsFrameTab, tab('c', () => h(Text, null, 'c'))]))
    expect(screen.queryByTestId('settings-tab-b')).toBeNull()
    expect(panel('a').getAttribute('aria-hidden')).not.toBe('true')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('follows a controlled selection and tells the press', () => {
    const onSelect = vi.fn()
    mount(h(SettingsFrame, { tabs: two, selected: 'b', onSelect }))
    expect(screen.getByLabelText('beta')).toBeTruthy()
    press('a')
    expect(onSelect).toHaveBeenCalledWith('a')
    expect(screen.queryByLabelText('alpha')).toBeNull()
  })

  it('says false outside a frame', () => {
    mount(h(Form, { name: 'free' }))
    expect(screen.getByText('alone')).toBeTruthy()
  })

  it('is the model', () => {
    expect(selectedTab(['a', 'b'], 'zz')).toBe('a')
    expect(selectedTab(['a', 'b'], 'b')).toBe('b')
    expect(selectedTab([], 'b')).toBeUndefined()
    expect(openedTabs(['a', 'gone'], ['a', 'b'], 'b')).toEqual(['a', 'b'])
  })
})
