/**
 * @vitest-environment jsdom
 *
 * Picking a place for something drawn on the picture: the list offers the places, a pick reaches the owner once and closes
 * the list (planning#1632).
 */
import React from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../../../testing/mount.js'
import { setTestViewport } from '../../../../testing/viewport-control.js'
import { OverlayPositionPicker } from '../OverlayPositionPicker.js'

const PHONE = { width: 390, height: 844 }

afterEach(() => {
  cleanup()
  setTestViewport(PHONE)
})

describe('OverlayPositionPicker', () => {
  it.each([
    ['the sheet of a phone', PHONE],
    ['the card of a wide window', { width: 1440, height: 900 }],
  ])('on %s a pick places the overlay and closes the list', async (_name, viewport) => {
    setTestViewport(viewport)
    const onChange = vi.fn()
    mountScreen(React.createElement(OverlayPositionPicker, { value: 'top-left', onChange }))
    fireEvent.click(screen.getByRole('button', { name: 'Position: Top left' }))
    const answer = await screen.findByRole('radio', { name: 'Bottom right' })
    expect(screen.getByRole('radio', { name: 'Top left' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('radio', { name: 'Off' })).toBeNull()
    fireEvent.click(answer)
    expect(onChange.mock.calls).toEqual([['bottom-right']])
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Bottom right' })).toBeNull())
  })
})
