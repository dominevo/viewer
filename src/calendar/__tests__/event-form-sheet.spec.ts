/**
 * @vitest-environment jsdom
 *
 * The edit form's two buttons that write: neither may start while the other is in flight.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { EventFormSheet } from '../EventFormSheet.js'
import { stateFromEvent } from '../calendar-form-model.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const event = { id: 'e1', calendarId: 'hub:family', title: 'Meeting', startMs: Date.now(), endMs: Date.now() + 3_600_000 }
const calendars = [{ id: 'hub:family', name: 'Family', source: 'addon', enabled: true, writes: ['create', 'update', 'delete'], color: '#336699', visible: true, defaultColor: '#000' }]

function form(over: { readonly saving: boolean; readonly deleting: boolean }) {
  return mountScreen(
    React.createElement(EventFormSheet, {
      visible: true,
      initial: stateFromEvent(event),
      editing: true,
      calendars: calendars as never,
      locale: 'en',
      saving: over.saving,
      deleting: over.deleting,
      error: null,
      onDelete: () => undefined,
      onSave: () => undefined,
      onClose: () => undefined,
    }),
  )
}
const disabled = (el: HTMLElement): boolean => el.closest('[aria-disabled="true"]') !== null || (el as HTMLButtonElement).disabled

afterEach(cleanup)

describe('EventFormSheet write buttons', () => {
  it('both are live while nothing is in flight', () => {
    const view = form({ saving: false, deleting: false })
    expect(disabled(view.getByTestId('calendar-form-delete'))).toBe(false)
    expect(disabled(view.getByTestId('calendar-form-save'))).toBe(false)
  })
  it('Delete is off while a save is in flight', () => {
    const view = form({ saving: true, deleting: false })
    expect(disabled(view.getByTestId('calendar-form-delete'))).toBe(true)
  })
  it('Save is off while a delete is in flight', () => {
    const view = form({ saving: false, deleting: true })
    expect(disabled(view.getByTestId('calendar-form-save'))).toBe(true)
  })
})
