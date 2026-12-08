/**
 * @vitest-environment jsdom
 *
 * The DateTimePicker MOUNTED: the month/day strips, the footage dots, "Same
 * time" vs "Choose", disabled future hours, and the one commit button.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { DateTimePicker, type DateTimePickerProps } from '../DateTimePicker.js'

afterEach(cleanup)

// Tuesday 2026-12-08 14:32 local; the playhead sits on yesterday 07:15.
const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const YESTERDAY = new Date(2026, 11, 7).getTime()
const PLAYHEAD = new Date(2026, 11, 7, 7, 15).getTime()

function mount(over: Partial<DateTimePickerProps> = {}): { onCommit: ReturnType<typeof vi.fn> } {
  const onCommit = vi.fn()
  mountScreen(
    React.createElement(DateTimePicker, {
      mode: 'datetime',
      dayMs: YESTERDAY,
      referenceMs: PLAYHEAD,
      nowMs: NOW,
      footageDays: new Set([YESTERDAY]),
      onCommit,
      ...over,
    }),
  )
  return { onCommit }
}

const radios = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
const commit = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-testid="datetime-commit"]')
  if (!el) throw new Error('no commit button')
  return el
}
const chooseLabel = (): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('*')].find((el) => el.textContent === 'Choose' && el.children.length === 0)
function pressChoose(): void {
  const label = chooseLabel()
  expect(label).toBeDefined()
  if (label) fireEvent.click(label.closest('[role="button"],[role="radio"],[role="tab"]') ?? label)
}
const isDisabled = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true'

describe('DateTimePicker', () => {
  it('the one button names where it goes and commits the day at the playhead time', () => {
    const { onCommit } = mount()
    expect(commit().textContent).toContain('Yesterday 07:15')
    fireEvent.click(commit())
    expect(onCommit).toHaveBeenCalledWith(PLAYHEAD)
  })

  it('"Choose" shows the hour histogram with the future hours disabled (today)', () => {
    const { onCommit } = mount({ dayMs: new Date(2026, 11, 8).getTime() })
    pressChoose()
    const hour = (h: number): HTMLElement | undefined => radios().find((el) => el.getAttribute('aria-label') === `${String(h).padStart(2, '0')}:00`)
    expect(hour(14) && isDisabled(hour(14) as HTMLElement)).toBe(false)
    expect(hour(15) && isDisabled(hour(15) as HTMLElement)).toBe(true)
    // The clock starts at the playhead's time of day; an hour bar jumps to it.
    expect(document.querySelector('[data-testid="datetime-clock"]')?.textContent).toBe('07:15')
    const hour9 = hour(9)
    if (hour9) fireEvent.click(hour9)
    expect(document.querySelector('[data-testid="datetime-clock"]')?.textContent).toBe('09:00')
    expect(commit().textContent).toContain('Today 09:00')
    fireEvent.click(commit())
    expect(onCommit).toHaveBeenCalledWith(new Date(2026, 11, 8, 9, 0).getTime())
  })

  it('a month with no footage is disabled; with no answer nothing is', () => {
    mount({ footageDays: new Set([YESTERDAY]) })
    const nov = radios().find((el) => el.getAttribute('aria-label')?.toLowerCase().startsWith('november'))
    expect(nov && isDisabled(nov)).toBe(true)
    cleanup()
    mount({ footageDays: null })
    const nov2 = radios().find((el) => el.getAttribute('aria-label')?.toLowerCase().startsWith('november'))
    expect(nov2 && isDisabled(nov2)).toBe(false)
  })

  it('date mode has no time section and commits the day midnight', () => {
    const { onCommit } = mount({ mode: 'date' })
    expect(chooseLabel()).toBeUndefined()
    expect(commit().textContent).toContain('Yesterday')
    fireEvent.click(commit())
    expect(onCommit).toHaveBeenCalledWith(YESTERDAY)
  })
})
