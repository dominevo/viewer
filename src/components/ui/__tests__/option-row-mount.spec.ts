/**
 * @vitest-environment jsdom
 *
 * OptionRow, MOUNTED: each state has its own accessible name (the word is part of it), right and wrong show the word
 * as text, a disabled row does not answer a press, and a long option wraps instead of being cut.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { OptionRow } from '../OptionRow.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

function mount(el: React.ReactElement) {
  return render(React.createElement(ThemeProvider, null, el))
}

describe('OptionRow', () => {
  it('idle: a radio named by the label alone, not checked', () => {
    mount(React.createElement(OptionRow, { label: 'Paris', state: 'idle', onPress: () => undefined }))
    expect(screen.getByRole('radio', { name: 'Paris' }).getAttribute('aria-checked')).toBe('false')
  })

  it('chosen: checked, and the name does not repeat it', () => {
    mount(React.createElement(OptionRow, { label: 'Paris', state: 'chosen', onPress: () => undefined }))
    expect(screen.getByRole('radio', { name: 'Paris' }).getAttribute('aria-checked')).toBe('true')
  })

  it('right: the word is in the name and drawn as text', () => {
    mount(React.createElement(OptionRow, { label: 'Paris', state: 'right', onPress: () => undefined }))
    expect(screen.getByRole('radio', { name: 'Paris, Right' })).toBeTruthy()
    expect(screen.getByText('Right')).toBeTruthy()
  })

  it('wrong: the word is in the name and drawn as text', () => {
    mount(React.createElement(OptionRow, { label: 'Lyon', state: 'wrong', onPress: () => undefined }))
    expect(screen.getByRole('radio', { name: 'Lyon, Wrong' })).toBeTruthy()
    expect(screen.getByText('Wrong')).toBeTruthy()
  })

  it('presses once, and not when disabled', () => {
    const onPress = vi.fn()
    mount(React.createElement(OptionRow, { label: 'Paris', state: 'idle', onPress }))
    fireEvent.click(screen.getByRole('radio', { name: 'Paris' }))
    expect(onPress).toHaveBeenCalledTimes(1)
    cleanup()
    const off = vi.fn()
    mount(React.createElement(OptionRow, { label: 'Paris', state: 'idle', onPress: off, disabled: true }))
    fireEvent.click(screen.getByRole('radio', { name: 'Paris' }))
    expect(off).not.toHaveBeenCalled()
  })

  it('a long option is not truncated', () => {
    const long = 'The river that runs through the middle of the old town and then out to the sea past the harbour'
    mount(React.createElement(OptionRow, { label: long, state: 'idle', onPress: () => undefined }))
    const text = screen.getByText(long)
    expect(getComputedStyle(text).textOverflow).not.toBe('ellipsis')
    expect(getComputedStyle(text).webkitLineClamp ?? '').not.toBe('1')
  })

  it('large text: the state word may move under the option, and the option keeps an explicit minimum so a long word breaks', () => {
    mount(React.createElement(OptionRow, { label: 'Marseille', state: 'wrong', onPress: () => undefined }))
    const label = screen.getByText('Marseille')
    const word = screen.getByText('Wrong')
    expect(label.parentElement).toBe(word.parentElement)
    const content = label.parentElement
    if (content === null) throw new Error('the option has no container')
    expect(getComputedStyle(content).flexWrap).toBe('wrap')
    expect(getComputedStyle(label).minWidth).toBe('60%')
    expect(getComputedStyle(word).maxWidth).toBe('100%')
  })
})
