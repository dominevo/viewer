import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { IconKey } from '@dominevo/types'

import { ChevronRight } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { CatalogIcon } from '../CatalogIcon.js'
import { CatalogIconSheet } from './CatalogIconSheet.js'
import { iconDisplayName } from './catalog-icon-sheet-model.js'

export interface CatalogIconPickerProps {
  /** The picked icon, or null when none. */
  readonly value: IconKey | null
  readonly onChange: (next: IconKey | null) => void
  /** The field's name; also the sheet's title. */
  readonly label: string
  /** What the cleared state reads as ("Default icon"); also the sheet's clearing tile. */
  readonly defaultLabel: string
  /** Drawn as the thumbnail while nothing is picked (what the default stands for). */
  readonly defaultIconKey?: IconKey
  readonly disabled?: boolean
  readonly testID?: string
}

/**
 * CatalogIconPicker — a field showing the picked catalog icon and opening the searchable icon sheet. The value is a
 * catalog key (the hub stores the key, each client draws its own glyph); `null` is "none picked".
 */
export function CatalogIconPicker({
  value,
  onChange,
  label,
  defaultLabel,
  defaultIconKey,
  disabled = false,
  testID,
}: CatalogIconPickerProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  return (
    <View>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t('v2.catalogIconPicker.hint')}
        style={[styles.field, { backgroundColor: colors.background, borderColor: colors.border, opacity: disabled ? 0.4 : 1 }]}
      >
        <View style={[styles.glyph, { backgroundColor: colors.surface }]}>
          {value !== null ? (
            <CatalogIcon iconKey={value} size={ICON.lg} color={colors.foreground} />
          ) : defaultIconKey !== undefined ? (
            <CatalogIcon iconKey={defaultIconKey} size={ICON.lg} color={colors.foregroundMuted} />
          ) : null}
        </View>
        <Text numberOfLines={1} style={[styles.text, { color: value === null ? colors.foregroundMuted : colors.foreground }]}>
          {value === null ? defaultLabel : iconDisplayName(value)}
        </Text>
        <ChevronRight size={ICON.md} color={colors.foregroundSubtle} />
      </Pressable>
      {open ? (
        <CatalogIconSheet
          title={label}
          defaultLabel={defaultLabel}
          current={value}
          onPick={onChange}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  glyph: { width: 32, height: 32, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, fontSize: TYPOGRAPHY.size.md },
})
