/** FilterChips — a row of chips over a few facets (status, node, kind). Controlled; `single` replaces and a second press clears, `multi` toggles. Built on the viewer's `FilterChip`. */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SPACING } from '../../theme/tokens.js'
import { FilterChip } from './FilterChip.js'
import { toggleChip, type ChipSelectMode } from './search-filter-model.js'

export interface FilterChipOption {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
  /** Drawn before the label (a small face, a dot); the caller sizes it, 18 pt or less keeps the chip's height. */
  readonly leading?: React.ReactNode
}

export interface FilterChipsProps {
  readonly options: readonly FilterChipOption[]
  readonly selected: readonly string[]
  readonly onChange: (selected: readonly string[]) => void
  readonly mode?: ChipSelectMode
  readonly testID?: string
  /** Wrap onto more lines instead of scrolling sideways, for a few chips that must all stay in view. */
  readonly wrap?: boolean
}

export function FilterChips({ options, selected, onChange, mode = 'multi', testID, wrap = false }: FilterChipsProps): React.JSX.Element {
  const chips = options.map((o) => (
    <FilterChip
      key={o.id}
      label={o.label}
      active={selected.includes(o.id)}
      disabled={o.disabled === true}
      leading={o.leading}
      onPress={() => onChange(toggleChip(selected, o.id, mode))}
    />
  ))
  if (wrap) {
    return (
      <View style={styles.wrap} testID={testID}>
        {chips}
      </View>
    )
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID={testID}>
      {chips}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  row: { gap: SPACING.md, alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, alignItems: 'center' },
})
