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
 * What the operator could always do stays: the search (name, room, type, detail, id), the Type /
 * Area / Location chips and "Reset filters" are `DeviceFilterBar` in the selector's toolbar, the
 * "x of y shown" count sits under it and a selected device the filters hide is counted below the
 * list. The filters narrow the groups; Select all acts on what they leave.
 *
 * A tick moves the value at once (the editor it sits in has its own Save); "Done" only closes. A
 * single choice commits and closes.
 */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SelectorGroup } from '@dominevo/ui-library/headless'

import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { Selector, type SelectorSourceState } from '../ui/selector/index.js'
import { DeviceFilterBar } from './DeviceFilterBar.js'
import {
  applyPickerFilters,
  groupPickerDevices,
  PICKER_NO_AREAS,
  PICKER_NO_FILTERS,
  pickerFacetOptions,
  pickerHiddenSelectedCount,
  type PickerFacetOption,
  type PickerFilters,
  type PickerGroup,
  type PickerId,
  type PickerItem,
} from './device-picker-model.js'
import { pickSingle } from './single-pick.js'
import type { DeviceListState } from './device-selection.js'

const UI = 'v2.nc.devicePicker'
const NO_OPTIONS: readonly PickerFacetOption[] = []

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
  const { colors } = useTheme()
  // The sheet is mounted only while open, so the filters start clean each time.
  const [filters, setFilters] = useState<PickerFilters>(PICKER_NO_FILTERS)
  const answered = state === 'answered' && devices !== undefined
  const source: SelectorSourceState = state === 'failed' ? 'failed' : answered ? 'ready' : 'loading'
  const list = useMemo((): readonly PickerItem<Id>[] => devices ?? [], [devices])
  const matches = useMemo(() => applyPickerFilters(list, filters, PICKER_NO_AREAS), [list, filters])
  const typeOptions = useMemo(
    () => pickerFacetOptions(list, 'type', filters.types, PICKER_NO_AREAS),
    [list, filters.types],
  )
  const areaOptions = useMemo(
    () => pickerFacetOptions(list, 'area', filters.areas, PICKER_NO_AREAS),
    [list, filters.areas],
  )
  const hiddenSelected = useMemo(() => pickerHiddenSelectedCount(value, list, matches), [list, value, matches])
  const searchPlaceholder = searchLabel ?? t(`${UI}.search`)

  const { groups, byValue } = useMemo(() => {
    const lookup = new Map<string, Id>()
    const built: SelectorGroup[] = groupPickerDevices(matches, []).map((group) => ({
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
  }, [matches, groupTitle, t])

  const toolbar = answered ? (
    <View>
      <DeviceFilterBar
        filters={filters}
        onFiltersChange={setFilters}
        typeOptions={typeOptions}
        areaOptions={areaOptions}
        locationOptions={NO_OPTIONS}
        areas={PICKER_NO_AREAS}
        searchPlaceholder={searchPlaceholder}
      />
      <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>
        {t(`${UI}.shown`, { shown: matches.length, total: list.length, selected: value.length })}
      </Text>
    </View>
  ) : undefined
  const footer =
    hiddenSelected > 0 ? (
      <Text testID="picker-hidden-selected" style={[styles.hint, { color: colors.foregroundSubtle }]}>
        {t(`${UI}.hiddenSelected`, { count: hiddenSelected })}
      </Text>
    ) : undefined

  const common = {
    label: title,
    groups,
    state: source,
    trigger: 'none' as const,
    open: true,
    // The filter bar is the search; the selector's own box would be a second one.
    searchable: false,
    collapsible: true,
    searching: filters.query.trim() !== '',
    onOpenChange: (open: boolean): void => {
      if (!open) onClose()
    },
    testID: 'device-picker',
    labelOverrides: {
      failed: unavailableLabel ?? t('v2.nc.rules.editor.devicesUnavailable'),
      noMatches: noMatchesLabel ?? t(`${UI}.noMatches`),
    },
    // The filters narrow the groups themselves, so the selector sees an empty list, not a no-match.
    ...(list.length > 0 && matches.length === 0 ? { emptyMessage: noMatchesLabel ?? t(`${UI}.noMatches`) } : {}),
    ...(toolbar !== undefined ? { toolbar } : {}),
    ...(footer !== undefined ? { footer } : {}),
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
      value={value.map(String).filter((text) => byValue.has(text))}
      // What the filters hide, and a selected id the list does not hold, stay in the value.
      onChange={(next) => {
        const kept = value.filter((id) => !byValue.has(String(id)))
        const picked = next.flatMap((text) => {
          const id = byValue.get(text)
          return id === undefined ? [] : [id]
        })
        onChange([...kept, ...picked])
      }}
    />
  )
}

const styles = StyleSheet.create({
  hint: { fontSize: 12, lineHeight: 17, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
})
