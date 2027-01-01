/**
 * @vitest-environment jsdom
 *
 * A phone sheet is capped to the window (`SheetModal`), so content taller than it must scroll inside the sheet with the
 * title and Done outside the scroller: a landscape phone, or a long list, otherwise pushes them off the bottom.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { Pressable, Text } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'

import { DateTimeSheet } from '../../../calendar/DateTimeSheet.js'
import { useStepUpSheet } from '../../../device-cert/DeviceEnrollmentProvider.js'
import { TileChoiceSheet } from '../../../device-tile-choice/TileChoiceSheet.js'
import { ReauthProvider, useReauth } from '../../../screens/settings/sign-in/ReauthSheet.js'
import { mountScreen } from '../../../testing/mount.js'
import { RangeEndSheet } from '../../../widgets/designer/create/RangeEndSheet.js'
import { TokenDetailSheet } from '../../tokens/TokenDetailSheet.js'
import { DateTimePickerSheet } from '../DateTimePicker.js'
import { MultiSelectSheet } from '../MultiSelectSheet.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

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

const open = async (name: string): Promise<void> => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name })))
}
const opener = (ask: () => void): React.ReactElement => React.createElement(Pressable, { accessibilityRole: 'button', onPress: ask }, React.createElement(Text, null, 'open'))

it('TokenDetailSheet: what can be done scrolls, the name stays', () => {
  const token = { id: 't1', subjectId: 'u1', label: 'Kitchen', scopes: [], createdAt: 1_790_000_000_000, expiresAt: null, lastUsedAt: null, revokedAt: null }
  mountScreen(React.createElement(TokenDetailSheet, { token, onClose: () => undefined }))
  expect(gives(scrollerOf(screen.getByTestId('token-revoke')))).toBe('1')
  expect(scrollerOf(screen.getByText('Kitchen'))).toBeNull()
})

it('DateTimePickerSheet: the picker scrolls, the title stays', () => {
  const now = 1_798_000_000_000
  mountScreen(React.createElement(DateTimePickerSheet, { visible: true, title: 'Jump to', onClose: () => undefined, mode: 'datetime', dayMs: now, referenceMs: now, nowMs: now, footageDays: null, onCommit: () => undefined, testID: 'picker' }))
  expect(gives(scrollerOf(screen.getByTestId('picker')))).toBe('1')
  expect(scrollerOf(screen.getByText('Jump to'))).toBeNull()
})

it('RangeEndSheet: the field and Done scroll, the title stays', () => {
  mountScreen(React.createElement(RangeEndSheet, { visible: true, title: 'Maximum', end: { kind: 'fixed', text: '10' }, main: undefined, onChange: () => undefined, onClose: () => undefined }))
  expect(gives(scrollerOf(screen.getByTestId('range-end-done')))).toBe('1')
  expect(gives(scrollerOf(screen.getByTestId('range-end-number')))).toBe('1')
  expect(scrollerOf(screen.getAllByText('Maximum')[0]!)).toBeNull()
})

it('ReauthSheet: the password and the buttons scroll', async () => {
  function Asks(): React.JSX.Element {
    const prove = useReauth()
    return opener(() => void prove('delete it'))
  }
  mountScreen(React.createElement(ReauthProvider, null, React.createElement(Asks)))
  await open('open')
  expect(gives(scrollerOf(screen.getByTestId('reauth-password')))).toBe('1')
  expect(gives(scrollerOf(screen.getByTestId('reauth-cancel')))).toBe('1')
})

it('the step-up sheet of an enrolment: the password and the buttons scroll', async () => {
  function Enrols(): React.JSX.Element {
    const { request, sheet } = useStepUpSheet(null, () => undefined)
    return React.createElement(React.Fragment, null, opener(() => void request({ serverUrl: 'http://hub.test', bearer: 'invented' })), sheet)
  }
  mountScreen(React.createElement(Enrols))
  await open('open')
  expect(gives(scrollerOf(screen.getByTestId('device-step-up-password')))).toBe('1')
  expect(gives(scrollerOf(screen.getByTestId('device-step-up-cancel')))).toBe('1')
})
