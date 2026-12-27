/**
 * @vitest-environment jsdom
 *
 * A phone sheet is capped to the window (`SheetModal`), so content taller than it must scroll inside the sheet with the
 * title and Done outside the scroller: a landscape phone, or a long list, otherwise pushes them off the bottom.
 */
import { cleanup, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, expect, it } from 'vitest'

import { DateTimeSheet } from '../../../calendar/DateTimeSheet.js'
import { TileChoiceSheet } from '../../../device-tile-choice/TileChoiceSheet.js'
import { mountScreen } from '../../../testing/mount.js'
import { MultiSelectSheet } from '../MultiSelectSheet.js'

afterEach(cleanup)

/** The nearest ancestor that scrolls down, or `null`. */
function scrollerOf(node: HTMLElement): HTMLElement | null {
  for (let at: HTMLElement | null = node; at !== null; at = at.parentElement) if (getComputedStyle(at).overflowY === 'auto') return at
  return null
}
const gives = (node: HTMLElement | null): string => (node === null ? 'no scroller' : getComputedStyle(node).flexShrink)

it('MultiSelectSheet: the options scroll, the title and Done stay', () => {
  const options = Array.from({ length: 40 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }))
  mountScreen(React.createElement(MultiSelectSheet, { visible: true, title: 'Pick', options, selected: [], onDone: () => undefined, onClose: () => undefined }))
  expect(gives(scrollerOf(screen.getByText('Option 39')))).toBe('1')
  expect([scrollerOf(screen.getByText('Done')), scrollerOf(screen.getByText('Pick'))]).toEqual([null, null])
})

it('DateTimeSheet: the month and the clock scroll, the title and Done stay', () => {
  mountScreen(React.createElement(DateTimeSheet, { visible: true, title: 'Start', valueMs: 1_798_000_000_000, withTime: true, locale: 'en', onConfirm: () => undefined, onClose: () => undefined }))
  expect(gives(scrollerOf(screen.getByText('Minute')))).toBe('1')
  expect([scrollerOf(screen.getByTestId('calendar-datetime-done')), scrollerOf(screen.getByText('Start'))]).toEqual([null, null])
})

it('TileChoiceSheet: the options scroll, and what went wrong is said outside them', () => {
  const options = { choice: null, automatic: { value: null, primaryControl: null, secondaryControls: [] }, values: [], controls: [] }
  mountScreen(React.createElement(TileChoiceSheet, { row: 'value', options: options as never, saving: false, failed: true, onPick: () => undefined, onClose: () => undefined }))
  expect(gives(scrollerOf(screen.getByTestId('tile-choice-option-automatic')))).toBe('1')
  expect(scrollerOf(screen.getByTestId('tile-choice-sheet-failed'))).toBeNull()
})
