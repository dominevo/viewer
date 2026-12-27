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
import { EMPTY_SEARCH, OUTDOOR, STATION, STATION_ID, OUTDOOR_ID, deviceEnd, slotGauge, slotValue, stationGauge, titledList, todayGauge } from '../fixtures/designer-fixtures.js'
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
vi.mock('../../../data/use-me.js', () => ({ useAdminVerdict: () => 'admin' }))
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
  render(React.createElement(ThemeProvider, null, React.createElement(CreateFlow, { initial, existing, onSave, onSaveSystem: vi.fn(), onDelete, onClose })))

const typeName = (name: string): void => void fireEvent.change(screen.getByTestId('widget-name'), { target: { value: name } })

const switchOf = (id: string): HTMLElement => {
  const host = screen.getByTestId(id)
  return host.getAttribute('role') === 'switch' ? host : within(host).getByRole('switch')
}
const toggle = (id: string): void => void fireEvent.click(switchOf(id))
const isOn = (id: string): boolean => {
  const found = switchOf(id)
  return found.getAttribute('aria-checked') === 'true' || (found instanceof HTMLInputElement && found.checked)
}

/** Reaches the page that holds the value, its unit and the gauge's ends. */
const openRange = (): void => void fireEvent.click(screen.getByTestId('widget-value-and-range'))

const bound = { ...newDraft('w1'), bindings: [{ key: 'main', deviceId: 7 }] }

describe('CreateFlow steps', () => {
  it('starts on Where, advances on a tap and steps back', () => {
    mount(newDraft('w1'), false)
    expect(screen.getByTestId('create-step-where')).toBeTruthy()
    fireEvent.click(screen.getByTestId('create-slot-lock-accessoryRectangular'))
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
  const upToValue = (type: string, onSave?: (draft: WidgetDraft) => SaveResult): void => {
    mount(newDraft('w1'), false, onSave)
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryCircular'))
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

  it("goes straight on for a device's state, which has no unit to ask about", () => {
    hub.items = [STATION]
    upToValue('control')
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
  })

  it('stays with the value, its unit off right under it, and saves the one slot with the choice', () => {
    hub.items = [STATION]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    upToValue('value', onSave)
    expect(screen.getByTestId('create-step-value')).toBeTruthy()
    expect(isOn('widget-show-unit')).toBe(false)
    toggle('widget-show-unit')
    fireEvent.click(screen.getByTestId('create-continue'))
    expect(screen.queryByTestId('widget-show-unit')).toBeNull()
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ place: 'watch', families: ['accessoryCircular'], showUnit: true, showRangeUnit: true })
  })

  it('asks nothing about the unit of a value that has none', () => {
    hub.items = [STATION]
    mount({ ...slotValue('watch', 'accessoryCircular'), bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'uvIndex' }] }, true)
    openRange()
    expect(screen.queryByTestId('widget-show-unit')).toBeNull()
  })

  it('says where there is no place for a unit', () => {
    hub.items = [STATION]
    mount(slotGauge('watch', 'accessoryCircular'), true)
    openRange()
    expect(screen.getByText('There is no room for the unit in this shape and style.')).toBeTruthy()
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
      fireEvent.click(screen.getByTestId('create-continue'))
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
      fireEvent.click(screen.getByTestId('create-continue'))
    }
    pick(TEMPERATURE)
    pick({ deviceId: OUTDOOR_ID, cap: 'numeric-sensor', path: 'value' })
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0].name).toBe('Balcony thermometer')
  })

  it('has one switch for the unit of the value and of the range, and leaves a stored widget as it is until it is touched', () => {
    hub.items = [STATION]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    const saved = (change: () => void): WidgetDraft | undefined => {
      cleanup()
      mount(stationGauge(), true, onSave)
      typeName('Other')
      openRange()
      expect(isOn('widget-show-unit')).toBe(true)
      change()
      fireEvent.click(screen.getByTestId('create-continue'))
      fireEvent.click(screen.getByTestId('widget-save-bar-save'))
      return onSave.mock.lastCall?.[0]
    }
    expect(saved(() => undefined)).toMatchObject({ showUnit: true, showRangeUnit: false })
    expect(saved(() => toggle('widget-show-unit'))).toMatchObject({ showUnit: false, showRangeUnit: false })
    expect(
      saved(() => {
        toggle('widget-show-unit')
        toggle('widget-show-unit')
      }),
    ).toMatchObject({ showUnit: true, showRangeUnit: true })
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

describe('the slot of a stored widget', () => {
  it('is not asked again: back from its first question leaves, after asking when there are edits', async () => {
    const onClose = vi.fn()
    mount(stationGauge(), true, vi.fn(), vi.fn(), onClose)
    const backToWhat = (): void => {
      fireEvent.click(screen.getByTestId('create-back'))
      fireEvent.click(screen.getByTestId('create-back'))
      expect(screen.getByTestId('create-step-what')).toBeTruthy()
    }
    typeName('Other')
    backToWhat()
    confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByTestId('create-back'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('create-step-where')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    confirm.mockResolvedValueOnce(true)
    fireEvent.click(screen.getByTestId('create-back'))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('offers the styles of its formats: no bar on a round face, every one for a widget saved with several', async () => {
    const open = async (draft: WidgetDraft): Promise<void> => {
      cleanup()
      mount(draft, true)
      fireEvent.click(screen.getByText('Style'))
      // The menu opens once its row was measured; "Three rows" is in both lists.
      await screen.findByText('Three rows')
    }
    await open(slotGauge('watch', 'accessoryCircular'))
    expect(screen.queryByText('Bar')).toBeNull()
    await open(stationGauge())
    expect(screen.getByText('Bar')).toBeTruthy()
  })
})

describe('the values of a list', () => {
  const listOn = (family: WidgetDraft['families'][number], count: number, patch: Partial<WidgetDraft> = {}): WidgetDraft => ({ ...titledList(count), title: '', showUnit: false, families: [family], ...patch })
  const openValues = (draft: WidgetDraft): void => {
    cleanup()
    mount(draft, true)
    fireEvent.click(screen.getByTestId('widget-value-and-range'))
  }

  it('are as many as the slot draws: two on a line, three rows in a rectangle, two under a title', () => {
    openValues(listOn('accessoryInline', 1))
    expect(screen.getByTestId('widget-add-row').textContent).toBe('Add a row (1 of 2)')
    expect(document.body.textContent).toContain('Pick up to 2 values')
    openValues(listOn('accessoryInline', 2))
    expect(screen.queryByTestId('widget-add-row')).toBeNull()
    openValues(listOn('accessoryRectangular', 2))
    expect(screen.getByTestId('widget-add-row').textContent).toBe('Add a row (2 of 3)')
    openValues(listOn('accessoryRectangular', 2, { title: 'Garden' }))
    expect(screen.queryByTestId('widget-add-row')).toBeNull()
  })

  it('says when the other style has room for more', () => {
    openValues(listOn('accessoryRectangular', 2))
    expect(document.body.textContent).toContain('Pick up to 3 values, each with its own caption. With the Grid style: 4.')
    openValues(listOn('accessoryRectangular', 2, { variant: 'grid' }))
    expect(document.body.textContent).not.toContain('With the')
    openValues(listOn('accessoryInline', 2))
    expect(document.body.textContent).not.toContain('With the')
  })

  it('have no caption to type on a line, which draws none', () => {
    openValues(listOn('accessoryInline', 2))
    expect(screen.queryByTestId('widget-caption-0')).toBeNull()
    expect(document.body.textContent).not.toContain('caption')
    openValues(listOn('accessoryRectangular', 2))
    expect(screen.getByTestId('widget-caption-0')).toBeTruthy()
  })

  it('a widget saved with more shows them all, to keep or remove, and takes no other', () => {
    openValues(listOn('accessoryInline', 4))
    expect(screen.getByTestId('widget-remove-row-3')).toBeTruthy()
    expect(screen.queryByTestId('widget-add-row')).toBeNull()
  })

  it('a title that would take the place of a value waits until one is removed', () => {
    mount(listOn('accessoryRectangular', 3), true)
    expect(screen.queryByTestId('widget-title')).toBeNull()
    expect(document.body.textContent).toContain('To add a title, keep 2 values at most.')
    cleanup()
    mount(listOn('accessoryRectangular', 2), true)
    expect(screen.getByTestId('widget-title')).toBeTruthy()
  })

  it('a style that would drop a value is not offered, and the page says why', () => {
    mount(listOn('accessoryRectangular', 4, { variant: 'grid' }), true)
    expect(screen.queryByText('Style')).toBeNull()
    expect(document.body.textContent).toContain('To choose Rows, keep 3 values at most.')
    cleanup()
    mount(listOn('accessoryRectangular', 3, { variant: 'grid' }), true)
    expect(screen.getByText('Style')).toBeTruthy()
  })
})

describe('a copy', () => {
  const copy = (initial: WidgetDraft, onSave: (draft: WidgetDraft) => SaveResult, onClose: () => void) =>
    render(React.createElement(ThemeProvider, null, React.createElement(CreateFlow, { initial, existing: false, copy: true, onSave, onSaveSystem: vi.fn(), onDelete: vi.fn(), onClose })))

  it('asks for its slot, then is ready to save there', () => {
    hub.items = [STATION]
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    copy(stationGauge(), onSave, vi.fn())
    fireEvent.click(screen.getByTestId('create-slot-home-small'))
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ place: 'home', families: ['small'], type: 'gauge', bindings: stationGauge().bindings })
  })

  it('says how many values the slot has no room for, and brings them back in a larger one', () => {
    copy(titledList(), vi.fn(), vi.fn())
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryInline'))
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
    expect(screen.getByTestId('widget-left-out').textContent).toBe('2 values were left out: this shape has no room for them.')
    fireEvent.click(screen.getByTestId('widget-value-and-range'))
    expect(screen.getByTestId('widget-left-out')).toBeTruthy()
    for (let step = 0; step < 2; step += 1) fireEvent.click(screen.getByTestId('create-back'))
    fireEvent.click(screen.getByTestId('create-slot-home-medium'))
    expect(screen.queryByTestId('widget-left-out')).toBeNull()
    fireEvent.click(screen.getByTestId('widget-value-and-range'))
    expect(screen.getByTestId('widget-caption-3')).toBeTruthy()
  })

  /** The draft a copy saves after `steps`. */
  const savedAfter = (initial: WidgetDraft, steps: () => void): WidgetDraft | undefined => {
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    copy(initial, onSave, vi.fn())
    steps()
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    return onSave.mock.lastCall?.[0]
  }
  const pickSlot = (slot: string): void => void fireEvent.click(screen.getByTestId(`create-slot-${slot}`))
  const backToSlots = (): void => {
    for (let step = 0; step < 3; step += 1) fireEvent.click(screen.getByTestId('create-back'))
  }

  it('renamed in a small slot, still gets back everything that slot left out', () => {
    hub.items = [STATION, OUTDOOR]
    const list = { ...titledList(), variant: 'grid' } as const
    const throughSlot = (slot: string) => savedAfter(list, () => {
      pickSlot(slot)
      typeName('Renamed')
      backToSlots()
      pickSlot('home-medium')
      expect(screen.queryByTestId('widget-left-out')).toBeNull()
    })
    const whole = { name: 'Renamed', type: 'list', variant: 'grid', title: list.title, bindings: list.bindings }
    expect(throughSlot('watch-accessoryCorner')).toMatchObject(whole)
    cleanup()
    expect(throughSlot('watch-accessoryInline')).toMatchObject(whole)
  })

  it('brings the values back when the style picked has room for them', async () => {
    hub.items = [STATION, OUTDOOR]
    const list = { ...titledList(), title: '' }
    const onSave = vi.fn<(draft: WidgetDraft) => SaveResult>(() => 'saved')
    copy(list, onSave, vi.fn())
    pickSlot('home-small')
    expect(screen.getByTestId('widget-left-out').textContent).toContain('1 value was left out')
    fireEvent.click(screen.getByText('Rows'))
    fireEvent.click(await screen.findByText('Grid'))
    await waitFor(() => expect(screen.queryByTestId('widget-left-out')).toBeNull())
    fireEvent.click(screen.getByTestId('widget-save-bar-save'))
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ variant: 'grid', bindings: list.bindings })
  })

  it('of a camera says nothing of values where there is no picture', () => {
    const camera: WidgetDraft = { ...newDraft('w1', 'home', 'camera'), name: 'Door', bindings: [{ key: 'main', deviceId: STATION_ID }] }
    copy(camera, vi.fn(), vi.fn())
    pickSlot('watch-accessoryCircular')
    fireEvent.click(screen.getByTestId('create-type-value'))
    expect(screen.getByTestId('create-step-value')).toBeTruthy()
    expect(screen.queryByTestId('widget-left-out')).toBeNull()
  })

  it('becomes a plain value where its type does not fit, and Discard drops it', () => {
    const onClose = vi.fn()
    copy(titledList(), vi.fn(), onClose)
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryCircular'))
    expect(screen.getByTestId('create-step-final')).toBeTruthy()
    expect(screen.getByTestId('widget-left-out').textContent).toContain('3 values were left out')
    cleanup()
    copy(stationGauge(), vi.fn(), onClose)
    fireEvent.click(screen.getByTestId('create-slot-watch-accessoryCircular'))
    fireEvent.click(screen.getByTestId('widget-save-bar-discard'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('is started from a stored widget with nothing left to save', () => {
    const onDuplicate = vi.fn()
    render(React.createElement(ThemeProvider, null, React.createElement(CreateFlow, { initial: stationGauge(), existing: true, onSave: vi.fn(), onSaveSystem: vi.fn(), onDelete: vi.fn(), onClose: vi.fn(), onDuplicate })))
    fireEvent.click(screen.getByTestId('widget-duplicate'))
    expect(onDuplicate).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('Save or discard your changes first')
    typeName('Other')
    fireEvent.click(screen.getByTestId('widget-duplicate'))
    expect(onDuplicate).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('widget-duplicate-note').textContent).toBe('Save or discard your changes first, then you can duplicate it.')
  })
})
