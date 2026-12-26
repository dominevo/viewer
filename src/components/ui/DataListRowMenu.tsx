/**
 * DataListRowMenu — the `⋯` of a {@link DataListRow}: its trigger, a 44×44 hit area that never reaches the row's tap. The
 * menu is `RowsMenu` (planning#960 §5.3, planning#1632).
 */
import React from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { kitIconFor } from '../../plugins/kit-shell.js'
import { MoreHorizontal } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RowsMenu } from './RowsMenu.js'
import { useMenuAnchor } from './use-menu-anchor.js'

export interface DataListMenuItem {
  readonly id: string
  readonly label: string
  /** A `KitIconName`. */
  readonly icon?: string
  readonly destructive?: boolean
  readonly onPress: () => void
}

/** The touch target of a row's trailing controls; two of them keep at least `SPACING.md` between them. */
export const ROW_CONTROL_HIT = 44

export function DataListRowMenu({ items, testID }: { readonly items: readonly DataListMenuItem[]; readonly testID?: string }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { ref, anchor, visible, show, onClose } = useMenuAnchor()
  const label = t('v2.dataList.rowMenu')
  return (
    <>
      <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label} hitSlop={0} style={styles.hit} onPress={show}>
        <MoreHorizontal size={20} color={colors.foregroundMuted} />
      </Pressable>
      <RowsMenu
        visible={visible}
        onClose={onClose}
        label={label}
        anchor={anchor}
        testID={testID}
        rows={items.map(({ icon, ...item }) => ({
          ...item,
          ...(icon !== undefined ? { icon: kitIconFor(icon) } : {}),
          ...(testID !== undefined ? { testID: `${testID}-${item.id}` } : {}),
        }))}
      />
    </>
  )
}

const styles = StyleSheet.create({
  hit: { width: ROW_CONTROL_HIT, height: ROW_CONTROL_HIT, alignItems: 'center', justifyContent: 'center' },
})
