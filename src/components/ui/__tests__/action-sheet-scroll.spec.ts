/**
 * @vitest-environment jsdom
 *
 * ActionSheet (planning#1577): rows that do not fit scroll inside the sheet, while its title and Cancel stay
 * put, and every row is still a button the keyboard and a screen reader reach.
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { ActionSheet, type ActionSheetAction } from '../ActionSheet.js'
import { DataListRowMenu } from '../DataListRowMenu.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { peekHeight } from '../action-sheet-model.js'
import { setTestViewport } from '../../../testing/viewport-control.js'

afterEach(cleanup)

const rows = (count: number, onPress: (id: string) => void = () => undefined): readonly ActionSheetAction[] =>
  Array.from({ length: count }, (_, i) => ({ id: `a${i}`, label: `Action ${i}`, description: `What ${i} does`, onPress: () => onPress(`a${i}`) }))

function mountSheet(actions: readonly ActionSheetAction[]): void {
  mountScreen(React.createElement(ActionSheet, { visible: true, title: 'config.yml', actions, onClose: () => undefined, testID: 'sheet' }))
}

describe('ActionSheet scrolling', () => {
  it('puts the rows in a scroller, with the title and Cancel outside it', () => {
    mountSheet(rows(11))
    const scroller = screen.getByTestId('sheet-rows')
    expect(getComputedStyle(scroller).overflowY).toBe('auto')
    expect(within(scroller).getAllByRole('button')).toHaveLength(11)
    expect(within(scroller).queryByText('Cancel')).toBeNull()
    expect(within(scroller).queryByText('config.yml')).toBeNull()
    expect(screen.getByText('Cancel')).toBeTruthy()
  })

  it('lets the scroller give way and never grow, and the sheet stay inside the window', () => {
    mountSheet(rows(11))
    const scroller = getComputedStyle(screen.getByTestId('sheet-rows'))
    expect([scroller.flexGrow, scroller.flexShrink]).toEqual(['0', '1'])
    expect(getComputedStyle(screen.getByTestId('sheet')).maxHeight).toBe('92%')
  })

  it('the last row is a named button in the tab order, and it acts', () => {
    const pressed = vi.fn()
    mountSheet(rows(11, pressed))
    const last = screen.getByRole('button', { name: 'Action 10' })
    expect(last.getAttribute('tabindex')).toBe('0')
    last.focus()
    expect(document.activeElement).toBe(last)
    fireEvent.click(last)
    expect(pressed).toHaveBeenCalledWith('a10')
  })
})

describe('peekHeight', () => {
  const eleven = Array.from({ length: 11 }, () => 60)

  it('ends the rows half-way through one when they do not all fit', () => {
    expect(peekHeight(eleven, 500)).toBe(450) // seven and a half
    expect(peekHeight(eleven, 510)).toBe(510)
    expect(peekHeight([60, 40, 80, 60], 190)).toBe(140) // rows of their own heights
  })

  it('leaves alone rows that fit, a rounding, and a view with no room for one and a half', () => {
    expect(peekHeight(eleven, 660)).toBeUndefined()
    expect(peekHeight(eleven, 659.5)).toBeUndefined()
    expect(peekHeight(eleven, 80)).toBeUndefined()
  })
})

describe('the hint of more rows', () => {
  const scroller = (): HTMLElement => screen.getByTestId('sheet-rows')
  /** What a device reports: every row, then the view the sheet left for them. */
  const layOut = (count: number, room: number): void => {
    for (let i = 0; i < count; i += 1) deliverLayoutTo(screen.getByTestId(`sheet-a${i}`), { width: 300, height: 60 })
    deliverLayoutTo(scroller(), { width: 300, height: room })
  }

  it('cuts the last visible row in half when there are more below', () => {
    mountSheet(rows(11))
    layOut(11, 500)
    expect(scroller().style.maxHeight).toBe('450px')
    // The view now reports the height it was given; that is not less room.
    deliverLayoutTo(scroller(), { width: 300, height: 449.5 })
    expect(scroller().style.maxHeight).toBe('450px')
  })

  it('does nothing when every row fits', () => {
    mountSheet(rows(3))
    layOut(3, 180)
    expect(scroller().style.maxHeight).toBe('')
  })

  it('measures again when the window changes', () => {
    setTestViewport({ width: 390, height: 844 })
    mountSheet(rows(11))
    layOut(11, 500)
    act(() => setTestViewport({ width: 390, height: 600 }))
    expect(scroller().style.maxHeight).toBe('')
    deliverLayoutTo(scroller(), { width: 300, height: 300 })
    expect(scroller().style.maxHeight).toBe('270px')
  })

  it('keeps the room it is told about before it is drawn for the new window: nobody says it twice', () => {
    setTestViewport({ width: 390, height: 844 })
    mountSheet(rows(11))
    layOut(11, 500)
    act(() => {
      setTestViewport({ width: 390, height: 600 })
      deliverLayoutTo(scroller(), { width: 300, height: 300 })
    })
    expect(scroller().style.maxHeight).toBe('270px')
  })
})

describe('the row menu of a list on a phone', () => {
  it('scrolls its rows too: a landscape phone is shorter than nine of them', async () => {
    setTestViewport({ width: 390, height: 844 })
    const items = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, label: `Menu ${i}`, onPress: () => undefined }))
    mountScreen(React.createElement(DataListRowMenu, { items, testID: 'more' }))
    fireEvent.click(screen.getByTestId('more'))
    const scroller = await screen.findByTestId('more-rows') // the anchor is measured on a timer
    expect(getComputedStyle(scroller).overflowY).toBe('auto')
    expect(getComputedStyle(scroller).flexShrink).toBe('1')
    expect(within(scroller).getAllByRole('menuitem')).toHaveLength(9)
  })
})
