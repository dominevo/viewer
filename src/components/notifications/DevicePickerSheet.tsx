/**
 * DevicePickerSheet — the device picker the rule editor opens (`ItemPicker.tsx`, D636), drawn by
 * the ONE standard {@link Selector}: the sheet on a phone, the card on a regular window, its rows
 * windowed from the shared row count up (hundreds of devices of one type — a fleet of sensors —
 * never mount hundreds of rows), "Select all" over what the search leaves and per group.
 *
 * It is the adapter between the picker's items and the selector's options: groups are (type,
 * room) — the node and package pickers pass their own `groupTitle` — and the ids, numbers or
 * strings, travel through the option value as text and come back through a lookup.
 *
 * A tick moves the value at once (the editor it sits in has its own Save); "Done" only closes. A
 * single choice commits and closes.
 */
import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { SelectorGroup } from '@dominevo/ui-library/headless'

import { Selector, type SelectorSourceState } from '../ui/selector/index.js'
import {
  groupPickerDevices,
  type PickerGroup,
  type PickerId,
  type PickerItem,
} from './device-picker-model.js'
import { pickSingle } from './single-pick.js'
import type { DeviceListState } from './device-selection.js'

const UI = 'v2.nc.devicePicker'

export interface DevicePickerSheetProps<Id extends PickerId = number> {
  readonly title: string
  /** The list, once answered; undefined while it is not. */
  readonly devices: readonly PickerItem<Id>[] | undefined
  readonly state: DeviceListState
  readonly value: readonly Id[]
  readonly onChange: (next: Id[]) => void
  /** A group header's text; the default is "<type> · <room>". */
  readonly groupTitle?: (group: PickerGroup<Id>) => string
  /** What a FAILED list says; the default speaks of cameras. */
  readonly unavailableLabel?: string
  /** The search field's placeholder; the default speaks of devices. */
  readonly searchLabel?: string
  /** What a search that matches nothing says; the default speaks of devices. */
  readonly noMatchesLabel?: string
  /** Pick exactly one: a tap replaces the value and closes the sheet; no per-group select/clear. */
  readonly single?: boolean
  readonly onClose: () => void
}

export function DevicePickerSheet<Id extends PickerId = number>({
  title,
  devices,
  state,
  value,
  onChange,
  groupTitle,
  unavailableLabel,
  searchLabel,
  noMatchesLabel,
  single = false,
  onClose,
}: DevicePickerSheetProps<Id>): React.JSX.Element {
  const { t } = useTranslation()
  const answered = state === 'answered' && devices !== undefined
  const source: SelectorSourceState = state === 'failed' ? 'failed' : answered ? 'ready' : 'loading'

  const { groups, byValue } = useMemo(() => {
    const lookup = new Map<string, Id>()
    const built: SelectorGroup[] = groupPickerDevices(devices ?? [], value).map((group) => ({
      id: group.key,
      title:
        groupTitle !== undefined
          ? groupTitle(group)
          : `${group.type ?? t(`${UI}.noType`)} · ${group.location ?? t(`${UI}.noRoom`)}`,
      options: group.devices.map((device) => {
        lookup.set(String(device.id), device.id)
        return {
          value: String(device.id),
          label: device.name,
          ...(device.detail !== undefined ? { detail: device.detail } : {}),
        }
      }),
    }))
    return { groups: built, byValue: lookup }
    // `value` only feeds the group's tick count, which the selector draws itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, groupTitle, t])

  const idsOf = (values: readonly string[]): Id[] =>
    values.flatMap((text) => {
      const id = byValue.get(text)
      return id === undefined ? [] : [id]
    })
  const common = {
    label: title,
    groups,
    state: source,
    trigger: 'none' as const,
    open: true,
    onOpenChange: (open: boolean): void => {
      if (!open) onClose()
    },
    testID: 'device-picker',
    labelOverrides: {
      failed: unavailableLabel ?? t('v2.nc.rules.editor.devicesUnavailable'),
      noMatches: noMatchesLabel ?? t(`${UI}.noMatches`),
      searchPlaceholder: searchLabel ?? t(`${UI}.search`),
    },
  }

  return single ? (
    <Selector
      {...common}
      kind="single"
      value={value.length > 0 ? String(value[0]) : null}
      onChange={(next) => {
        const id = byValue.get(next)
        if (id !== undefined) onChange(pickSingle(id))
      }}
    />
  ) : (
    <Selector
      {...common}
      kind="multi"
      emptyMeans="none"
      selectAll
      value={value.map(String)}
      // A selected id the list no longer holds stays in the value: the selector only hands back
      // what it draws, so what it does not draw is carried over.
      onChange={(next) => {
        const kept = value.filter((id) => !byValue.has(String(id)))
        onChange([...kept, ...idsOf(next)])
      }}
    />
  )
}
