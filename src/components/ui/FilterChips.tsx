/** FilterChips — a row of chips over a few facets (status, node, kind). Controlled; `single` replaces and a second press clears, `multi` toggles. Built on the viewer's `FilterChip`. */
import React from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { SPACING } from '../../theme/tokens.js'
import { FilterChip } from './FilterChip.js'
import { toggleChip, type ChipSelectMode } from './search-filter-model.js'

export interface FilterChipOption {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
}

export interface FilterChipsProps {
  readonly options: readonly FilterChipOption[]
  readonly selected: readonly string[]
  readonly onChange: (selected: readonly string[]) => void
  readonly mode?: ChipSelectMode
  readonly testID?: string
}

export function FilterChips({ options, selected, onChange, mode = 'multi', testID }: FilterChipsProps): React.JSX.Element {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID={testID}>
      {options.map((o) => (
        <FilterChip
          key={o.id}
          label={o.label}
          active={selected.includes(o.id)}
          disabled={o.disabled === true}
          onPress={() => onChange(toggleChip(selected, o.id, mode))}
        />
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  row: { gap: SPACING.md, alignItems: 'center' },
})
