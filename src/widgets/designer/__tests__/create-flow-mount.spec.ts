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
import { newDraft, type DraftBinding, type WidgetDraft } from '../widget-draft.js'
import type { TodayAnswer } from '../today-ends.js'
import type { PreviewContent } from '../preview-content.js'
import type { SaveResult } from '../widget-save.js'
import { EMPTY_SEARCH, OUTDOOR, STATION, STATION_ID, OUTDOOR_ID, deviceEnd, stationGauge, titledList, todayGauge } from '../fixtures/designer-fixtures.js'
import { CreateFlow } from '../create/CreateFlow.js'
import type { PickedValue } from '../../../components/device-value-picker/device-value-picker-model.js'
import { useUnsavedChangesGuard } from '../../../hooks/unsaved-changes-guard.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: vi.fn() }) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => undefined }))
const confirm = vi.hoisted(() => vi.fn<(options: unknown) => Promise<boolean>>())
vi.mock('../../../components/ui/confirm.js', () => ({ useConfirm: () => confirm }))
// The hub's own rule, in small: a device answers with the values of the capabilities ASKED for, and with none without an ask.
const hub = vi.hoisted((): { items: readonly DeviceSearchItem[]; missingIds: readonly number[]; answered: boolean } => ({ items: [], missingIds: [], answered: true }))
// The picker's sheet, in small: one press picks the value the spec put there.
const TEMPERATURE: PickedValue = { deviceId: 7, cap: 'weather-station', path: 'temperature' }
const sheet = vi.hoisted((): { next: PickedValue | null } => ({ next: null }))
vi.mock('../../../components/device-value-picker/DeviceValueSheet.js', () => ({
  DeviceValueSheet: ({ onChange }: { readonly onChange: (next: readonly PickedValue[]) => void }) =>
    React.createElement('button', { 'data-testid': 'pick-value', onClick: () => onChange(sheet.next === null ? [] : [sheet.next]) }),
}))
vi.mock('../../../components/device-value-picker/use-device-search.js', () => ({
  useResolvedDevices: (ids: readonly number[], requires: DeviceSearchRequires | undefined) => {
    const caps = requires?.caps ?? []
    const items = hub.items.filter((i) => ids.includes(i.id)).map((i) => ({ ...i, values: i.values.filter((v) => caps.includes(v.cap)) }))
    return { result: hub.answered ? { ...EMPTY_SEARCH, items, missingIds: hub.missingIds.filter((id) => ids.includes(id)) } : undefined, isError: false }
  },
}))
const today = vi.hoisted((): { answer: TodayAnswer; asked: (DraftBinding | undefined)[] } => ({ answer: { kind: 'unknown' }, asked: [] }))
vi.mock('../use-today-extremes.js', () => ({
  useTodayExtremes: (binding: DraftBinding | undefined): TodayAnswer => {
    today.asked.push(binding)
    return today.answer
  },
}))
const preview = vi.hoisted((): { last: PreviewContent | null } => ({ last: null }))
vi.mock('../create/PreviewStage.js', () => ({
  PreviewStage: ({ content }: { readonly content: PreviewContent }) => {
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
  today.answer = { kind: 'unknown' }
  today.asked = []
  preview.last = null
  useUnsavedChangesGuard.setState({ dirtyCount: 0 })
})

const mount = (initial: WidgetDraft, existing: boolean, onSave: (draft: WidgetDraft) => SaveResult = vi.fn(), onDelete: () => void = vi.fn(), onClose: () => void = vi.fn()) =>
  render(React.createElement(ThemeProvider, null, React.createElement(CreateFlow, { initial, existing, onSave, onDelete, onClose })))

const typeName = (name: string): void => void fireEvent.change(screen.getByTestId('widget-name'), { target: { value: name } })

/** Reaches the page that holds the gauge's ends. */
const openRange = (): void => void fireEvent.click(screen.getByTestId('widget-value-and-range'))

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
    expect(preview.last?.values.get('main')).toMatchObject({ number: '12.5', unit: '°C' })
    expect([preview.last?.low, preview.last?.high]).toEqual(['5', '20'])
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
    expect(preview.last?.values.get('main')).toMatchObject({ number: '7', unit: '%' })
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

describe('CreateFlow value page', () => {
  const upToValue = (type: string): void => {
    mount(newDraft('w1'), false)
    fireEvent.click(screen.getByTestId('create-place-watch'))
    fireEvent.click(screen.getByTestId(`create-type-${type}`))
    fireEvent.click(screen.getByTestId('dvp-add'))
    sheet.next = TEMPERATURE
    fireEvent.click(screen.getByTestId('pick-value'))
  }

  it('keeps a gauge on the page of its value after the pick, with its ends there, and goes on with Continue', () => {
    hub.items = [STATION]
    upToValue('gauge')
    expect(screen.getByTestId('create-step-value')).toBeTruthy()
    expect(screen.getByTestId('widget-range-min')).toBeTruthy()
    expect(screen.getByTestId('create-step-pill').textContent).toContain('3')
    fireEvent.click(screen.getByTestId('create-continue'))
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
    expect(screen.queryByTestId('widget-range-min')).toBeNull()
  })

  it('goes straight on for a type with one value', () => {
    hub.items = [STATION]
    upToValue('value')
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
  })

  it('reaches the value, the ends and the zones of a stored gauge from its last page', () => {
    hub.items = [STATION]
    mount({ ...stationGauge(), variant: 'zones', zones: [{ kind: 'fixed', text: '10' }] }, true)
    const row = screen.getByTestId('widget-value-and-range').textContent
    expect(row).toContain('Weather station › Temperature')
    expect(row).toContain('5 °C – 20 °C')
    openRange()
    expect(screen.getByTestId('widget-value-0')).toBeTruthy()
    expect(screen.getByTestId('widget-zone-0')).toBeTruthy()
  })

  it('stays on the page while an end is wrong, and says it there', () => {
    hub.items = [STATION]
    mount({ ...stationGauge(), rangeMin: { kind: 'fixed', text: 'abc' } }, true)
    openRange()
    expect(screen.queryByTestId('widget-range-min-error')).toBeNull()
    fireEvent.click(screen.getByTestId('create-continue'))
    expect(screen.getByTestId('widget-range-min-error')).toBeTruthy()
  })

  it('a Save with a wrong end goes to the page of the end; with only the name missing it stays', () => {
    const onSave = vi.fn()
    mount({ ...stationGauge(), rangeMin: { kind: 'fixed', text: 'abc' } }, true, onSave)
    typeName('Other')
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(screen.getByTestId('widget-range-min-error')).toBeTruthy()
    cleanup()
    mount(stationGauge(), true, onSave)
    typeName('')
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('CreateFlow units', () => {
  const POWER: PickedValue = { deviceId: 9, cap: 'power-meter', path: 'power' }
  const METER: DeviceSearchItem = { ...OUTDOOR, values: [{ cap: 'power-meter', path: 'power', label: 'Power', reading: '450 W', unit: null, quantity: 'power' }] }

  it('shows the value and the ends in the unit of the design', () => {
    hub.items = [STATION]
    mount({ ...stationGauge(), unit: '°F' }, true)
    expect(preview.last?.values.get('main')).toMatchObject({ number: '54.5', unit: '°F' })
    expect(preview.last?.fraction).toBeCloseTo(0.5)
  })

  it('offers no unit for a value whose quantity has only one', () => {
    hub.items = [STATION]
    const humidity = { ...newDraft('w1'), name: 'H', bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'humidity' }] }
    mount(humidity, true)
    expect(screen.queryByText('Unit')).toBeNull()
    expect(screen.getByText('Decimals')).toBeTruthy()
    cleanup()
    mount(stationGauge(), true)
    expect(screen.getByText('Unit')).toBeTruthy()
  })

  it('drops a unit the new value cannot be shown in, and keeps one it can', () => {
    hub.items = [STATION, METER]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    const saved = (unit: string, next: PickedValue): string | null => {
      sheet.next = next
      mount({ ...newDraft('w1'), name: 'N', unit, bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'humidity' }] }, true, onSave)
      fireEvent.click(screen.getByTestId('create-back'))
      fireEvent.click(screen.getByTestId('dvp-add'))
      fireEvent.click(screen.getByTestId('pick-value'))
      fireEvent.click(screen.getByTestId('widget-save-bar-save'))
      cleanup()
      return onSave.mock.lastCall?.[0].unit ?? null
    }
    expect(saved('kW', TEMPERATURE)).toBeNull()
    expect(saved('kW', POWER)).toBe('kW')
  })
})

describe('CreateFlow fills in what nobody typed', () => {
  const PRESSURE: PickedValue = { deviceId: STATION_ID, cap: 'weather-station', path: 'pressure' }
  const UV: PickedValue = { deviceId: STATION_ID, cap: 'weather-station', path: 'uvIndex' }
  const repick = (next: PickedValue): void => {
    sheet.next = next
    fireEvent.click(screen.getByTestId('dvp-add'))
    fireEvent.click(screen.getByTestId('pick-value'))
  }
  const ends = (): readonly (string | null)[] => ['widget-range-min', 'widget-range-max'].map((id) => screen.getByTestId(id).textContent)

  it('suggests the usual ends of the value, another value its own, and none for one that has none', () => {
    hub.items = [STATION]
    mount({ ...newDraft('w1', 'watch', 'gauge'), name: '' }, true)
    fireEvent.click(screen.getByTestId('create-back'))
    repick(TEMPERATURE)
    expect(ends().join()).toMatch(/-10 °C.*40 °C/)
    repick(PRESSURE)
    expect(ends().join()).toMatch(/980 hPa.*1040 hPa/)
    repick(UV)
    expect(ends().join()).not.toMatch(/\d/)
  })

  it('leaves an end the person set, and a name the person typed', () => {
    hub.items = [STATION]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    mount({ ...stationGauge(), name: 'Mine', rangeMin: { kind: 'fixed', text: '3' }, rangeMax: { kind: 'fixed', text: '30' } }, true, onSave)
    fireEvent.click(screen.getByTestId('create-back'))
    repick(PRESSURE)
    fireEvent.click(screen.getByTestId('create-continue'))
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ name: 'Mine', rangeMin: { text: '3' }, rangeMax: { text: '30' } })
  })

  it('names the widget after the device until the person types a name', () => {
    hub.items = [STATION, OUTDOOR]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    mount(newDraft('w1', 'watch', 'value'), true, onSave)
    const pick = (next: PickedValue): void => {
      fireEvent.click(screen.getByTestId('create-back'))
      repick(next)
    }
    pick(TEMPERATURE)
    pick({ deviceId: OUTDOOR_ID, cap: 'numeric-sensor', path: 'value' })
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0].name).toBe('Balcony thermometer')
  })

  it('hides the units the switches turn off, the ends only for a gauge', () => {
    hub.items = [STATION]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    mount(stationGauge(), true, onSave)
    const toggle = (id: string): void => {
      const host = screen.getByTestId(id)
      fireEvent.click(host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch'))
    }
    toggle('widget-show-unit')
    toggle('widget-show-range-unit')
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ showUnit: false, showRangeUnit: true })
    cleanup()
    mount({ ...stationGauge(), type: 'value', variant: 'number' }, true)
    expect(screen.getByTestId('widget-show-unit')).toBeTruthy()
    expect(screen.queryByTestId('widget-show-range-unit')).toBeNull()
  })
})

describe("today's minimum and maximum as the ends", () => {
  const known = { kind: 'known', extremes: { min: 8, max: 16 } } as const
  const toggleToday = (): void => {
    const host = screen.getByTestId('widget-today-ends')
    fireEvent.click(host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch'))
  }

  it('are offered only by a hub that answers them', () => {
    hub.items = [STATION]
    mount(stationGauge(), true)
    openRange()
    expect(today.asked[0]).toMatchObject({ deviceId: STATION_ID, path: 'temperature' })
    expect(screen.queryByTestId('widget-today-ends')).toBeNull()
    cleanup()
    today.answer = known
    mount(stationGauge(), true)
    openRange()
    expect(screen.getByTestId('widget-today-ends')).toBeTruthy()
  })

  it('take the place of both ends, are drawn, and give the ends back', () => {
    hub.items = [STATION]
    today.answer = known
    mount(stationGauge(), true)
    openRange()
    toggleToday()
    expect(within(screen.getByTestId('widget-range-min')).getByText('8.0 °C')).toBeTruthy()
    fireEvent.click(screen.getByTestId('widget-range-min'))
    expect(screen.queryByTestId('range-end-sheet')).toBeNull()
    toggleToday()
    expect(within(screen.getByTestId('widget-range-min')).getByText('5 °C')).toBeTruthy()
  })

  it('stay on a stored design whose hub does not answer, and say when the hub has none to give', () => {
    hub.items = [STATION]
    mount(todayGauge(), true)
    openRange()
    expect(screen.getByTestId('widget-today-ends')).toBeTruthy()
    expect(within(screen.getByTestId('widget-range-min')).getByText('—')).toBeTruthy()
    cleanup()
    today.answer = { kind: 'known', extremes: null }
    mount(todayGauge(), true)
    openRange()
    expect(screen.getByText('Today’s lowest and highest are not available now.')).toBeTruthy()
  })
})

describe("today's minimum and maximum under a value", () => {
  const value = (): WidgetDraft => ({ ...stationGauge(), type: 'value', variant: 'number' })

  it('is a choice of the plain number, offered by a hub that answers them and saved with the design', () => {
    hub.items = [STATION]
    mount(value(), true)
    expect(screen.queryByTestId('widget-show-today')).toBeNull()
    cleanup()
    today.answer = { kind: 'known', extremes: { min: 8, max: 16 } }
    mount({ ...value(), variant: 'trend' }, true)
    expect(screen.queryByTestId('widget-show-today')).toBeNull()
    cleanup()
    const onSave = vi.fn((_draft: WidgetDraft): SaveResult => 'saved')
    mount(value(), true, onSave)
    const host = screen.getByTestId('widget-show-today')
    fireEvent.click(host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch'))
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByTestId('widget-save-bar')).getByText('Save'))
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({ showToday: true })
  })
})

describe('the title', () => {
  it('is a field of a list only, and is saved', () => {
    const onSave = vi.fn((_draft: WidgetDraft): SaveResult => 'saved')
    mount(stationGauge(), true)
    expect(screen.queryByTestId('widget-title')).toBeNull()
    cleanup()
    mount(titledList(), true, onSave)
    fireEvent.change(screen.getByTestId('widget-title'), { target: { value: 'Outside' } })
    fireEvent.click(within(screen.getByTestId('widget-save-bar')).getByText('Save'))
    expect(onSave.mock.calls[0]?.[0].title).toBe('Outside')
  })
})
