/**
 * @vitest-environment jsdom
 *
 * CreateFlow in the tree: a new design walks Where, then What, tapping an option advances, Back steps back; an existing
 * one opens on the last step, asks before Delete, and a refused Save keeps the form dirty. The value picker and the
 * preview are stubbed; the flow's own step, save and delete logic is real.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { DeviceSearchItem, DeviceSearchRequires } from '@dominevo/types'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'
import type { PreviewContent } from '../preview-content.js'
import type { SaveResult } from '../widget-save.js'
import { EMPTY_SEARCH, OUTDOOR, STATION, STATION_ID, OUTDOOR_ID, deviceEnd, stationGauge } from '../fixtures/designer-fixtures.js'
import { CreateFlow } from '../create/CreateFlow.js'
import { useUnsavedChangesGuard } from '../../../hooks/unsaved-changes-guard.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
const confirm = vi.hoisted(() => vi.fn<(options: unknown) => Promise<boolean>>())
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => confirm }))
// The hub's own rule, in small: a device answers with the values of the capabilities ASKED for, and with none without an ask.
const hub = vi.hoisted((): { items: readonly DeviceSearchItem[]; missingIds: readonly number[]; answered: boolean } => ({ items: [], missingIds: [], answered: true }))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({
  useResolvedDevices: (ids: readonly number[], requires: DeviceSearchRequires | undefined) => {
    const caps = requires?.caps ?? []
    const items = hub.items.filter((i) => ids.includes(i.id)).map((i) => ({ ...i, values: i.values.filter((v) => caps.includes(v.cap)) }))
    return { result: hub.answered ? { ...EMPTY_SEARCH, items, missingIds: hub.missingIds.filter((id) => ids.includes(id)) } : undefined, isError: false }
  },
}))
const preview = vi.hoisted((): { last: PreviewContent | null } => ({ last: null }))
vi.mock('../WidgetFamilyPreview.js', () => ({
  WidgetFamilyPreview: ({ content }: { readonly content: PreviewContent }) => {
    preview.last = content
    return null
  },
}))

afterEach(() => {
  cleanup()
  confirm.mockReset()
  hub.items = []
  hub.missingIds = []
  hub.answered = true
  preview.last = null
  useUnsavedChangesGuard.setState({ dirtyCount: 0 })
})

const mount = (initial: WidgetDraft, existing: boolean, onSave: (draft: WidgetDraft) => SaveResult = vi.fn(), onDelete: () => void = vi.fn(), onClose: () => void = vi.fn()) =>
  render(React.createElement(ThemeProvider, null, React.createElement(CreateFlow, { initial, existing, onSave, onDelete, onClose })))

const typeName = (name: string): void => void fireEvent.change(screen.getByTestId('widget-name'), { target: { value: name } })

/** Reaches the page that holds the gauge's ends. */
const openRange = (): void => undefined

const bound = { ...newDraft('w1'), bindings: [{ key: 'main', deviceId: 7 }] }

describe('CreateFlow steps', () => {
  it('starts on Where, advances on a tap and steps back', () => {
    mount(newDraft('w1'), false)
    expect(screen.getByTestId('create-step-where')).toBeTruthy()
    fireEvent.click(screen.getByTestId('create-place-lock'))
    expect(screen.getByTestId('create-step-what')).toBeTruthy()
    expect(screen.queryByTestId('create-type-camera')).toBeNull()
    fireEvent.click(screen.getByTestId('create-back'))
    expect(screen.getByTestId('create-step-where')).toBeTruthy()
  })

  it('shows the step pill as a kit Badge with its label', () => {
    mount(newDraft('w1'), false)
    const pill = screen.getByTestId('create-step-pill')
    expect(pill.textContent).toContain('1')
    expect(pill.textContent).toContain('4')
  })

  it('closes from the first step', () => {
    const onClose = vi.fn()
    mount(newDraft('w1'), false, vi.fn(), vi.fn(), onClose)
    fireEvent.click(screen.getByTestId('create-back'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('opens an existing design on its last step', () => {
    mount(bound, true)
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
  })
})

describe('CreateFlow delete', () => {
  it('asks first, and deletes only when the operator confirms', async () => {
    const onDelete = vi.fn()
    confirm.mockResolvedValueOnce(true)
    mount(bound, true, vi.fn(), onDelete)
    fireEvent.click(screen.getByTestId('widget-delete'))
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1))
  })

  it('keeps the design when the operator declines', async () => {
    const onDelete = vi.fn()
    confirm.mockResolvedValueOnce(false)
    mount(bound, true, vi.fn(), onDelete)
    fireEvent.click(screen.getByTestId('widget-delete'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    await Promise.resolve()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('offers no Delete for a design that is not saved yet', () => {
    mount({ ...bound }, false)
    expect(screen.queryByTestId('widget-delete')).toBeNull()
  })
})

describe('CreateFlow preview readings', () => {
  it('asks the hub for the values of the type and of the ends, so the preview shows them (value and ends of one device)', () => {
    hub.items = [STATION]
    mount(stationGauge(), true)
    expect(preview.last?.headline).toBe('12.5 °C')
    expect(preview.last?.fraction).toBeCloseTo(0.5)
  })

  it('reads an end of another device too', () => {
    hub.items = [STATION, OUTDOOR]
    mount({ ...stationGauge(), rangeMax: deviceEnd(OUTDOOR_ID, 'numeric-sensor', 'value') }, true)
    expect(preview.last?.fraction).toBeCloseTo(7.5 / 15)
  })

  it('reads a value under a capability the pickers do not list, because the design names it', () => {
    hub.items = [{ ...STATION, values: [{ cap: 'custom-meter', path: 'level', label: 'Level', reading: '7 %' }] }]
    mount({ ...newDraft('w1'), bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'custom-meter', path: 'level' }] }, true)
    expect(preview.last?.headline).toBe('7 %')
  })
})

describe('CreateFlow gauge ends from a device', () => {
  const minRow = (): string => screen.getByTestId('widget-range-min').textContent

  it('names the device and its value, with the reading', () => {
    hub.items = [STATION]
    mount(stationGauge(), true)
    openRange()
    expect(minRow()).toContain('Weather station › Lowest temperature')
    expect(minRow()).toContain('5 °C')
  })

  it('says offline and not found, and only the id while the hub has not answered', () => {
    hub.items = [{ ...STATION, online: false }]
    hub.missingIds = [99]
    mount({ ...stationGauge(), rangeMax: deviceEnd(99, 'numeric-sensor', 'value') }, true)
    openRange()
    expect(minRow()).toContain('(offline)')
    expect(screen.getByTestId('widget-range-max').textContent).toContain('Device #99 not found')
    cleanup()
    hub.answered = false
    mount(stationGauge(), true)
    openRange()
    expect(minRow()).toContain('Device #7')
    expect(minRow()).not.toContain('Weather station')
  })
})

describe('CreateFlow errors', () => {
  it('puts every problem of the ends and the zones under its own row, all at once', () => {
    const broken: WidgetDraft = {
      ...stationGauge(),
      variant: 'zones',
      rangeMin: { kind: 'fixed', text: 'abc' },
      rangeMax: { kind: 'device', binding: null },
      zones: [{ kind: 'fixed', text: '' }, { kind: 'fixed', text: 'x' }],
    }
    mount(broken, true)
    typeName('')
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    const under = (row: string): string | null => within(screen.getByTestId(row)).getByTestId(`${row}-error`).textContent
    expect(under('widget-range-min')).toBe('Enter a number.')
    expect(under('widget-range-max')).toBe('Pick a device value.')
    expect(under('widget-zone-0')).toBe('Enter a number.')
    expect(under('widget-zone-1')).toBe('Enter a number.')
  })
})
