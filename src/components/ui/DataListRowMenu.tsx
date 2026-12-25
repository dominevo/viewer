/**
 * DataListRowMenu — the `⋯` of a {@link DataListRow}: an anchored menu on a wide layout, a sheet on
 * the phone (planning#960 §5.3). The trigger is a 44×44 hit area and never reaches the row's tap.
 */
import type { ViewInstance } from 'react-native'
import React, { useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'

import { kitIconFor } from '../../plugins/kit-shell.js'
import { MoreHorizontal, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { MENU, SPACING } from '../../theme/tokens.js'
import { AnchoredMenu } from './AnchoredMenu.js'
import type { AnchorRect } from './dropdown-placement.js'
import { WIDE_TABLE_MIN_WIDTH } from './data-list-table-model.js'
import { MenuRow } from './MenuRow.js'
import { PickerSheet, PickerSheetButton } from './PickerSheet.js'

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
  const { width } = useWindowDimensions()
  const ref = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const [open, setOpen] = useState(false)
  const close = (): void => setOpen(false)
  const rows = items.map((item) => (
    <MenuRow
      key={item.id}
      label={item.label}
      {...(item.icon !== undefined ? { icon: kitIconFor(item.icon) } : {})}
      {...(item.destructive === true ? { destructive: true } : {})}
      testID={testID === undefined ? undefined : `${testID}-${item.id}`}
      onPress={() => {
        close()
        item.onPress()
      }}
    />
  ))
  return (
    <>
      <Pressable
        ref={ref}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={t('v2.dataList.rowMenu')}
        hitSlop={0}
        style={styles.hit}
        onPress={() => {
          ref.current?.measureInWindow((x, y, w, h) => {
            setAnchor({ x, y, width: w, height: h })
            setOpen(true)
          })
        }}
      >
        <MoreHorizontal size={20} color={colors.foregroundMuted} />
      </Pressable>
      {open && width >= WIDE_TABLE_MIN_WIDTH ? (
        <AnchoredMenu visible onRequestClose={close} anchor={anchor} align="end" fit estimatedHeight={items.length * 48 + 2 * MENU.inset}>
          <View>{rows}</View>
        </AnchoredMenu>
      ) : null}
      {open && width < WIDE_TABLE_MIN_WIDTH ? (
        <PickerSheet
          title={t('v2.dataList.rowMenu')}
          onClose={close}
          headerRight={
            <PickerSheetButton label={t('v2.common.close')} onPress={close}>
              <X size={16} color={colors.foreground} />
            </PickerSheetButton>
          }
        >
          <ScrollView testID={testID === undefined ? undefined : `${testID}-rows`} style={styles.scroll} contentContainerStyle={styles.sheet} alwaysBounceVertical={false}>
            {rows}
          </ScrollView>
        </PickerSheet>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  hit: { width: ROW_CONTROL_HIT, height: ROW_CONTROL_HIT, alignItems: 'center', justifyContent: 'center' },
  // As tall as its rows, shorter when the sheet's height cap says so.
  scroll: { flexGrow: 0, flexShrink: 1 },
  sheet: { paddingBottom: SPACING.lg },
})
