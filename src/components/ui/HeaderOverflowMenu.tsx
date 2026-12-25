/**
 * HeaderOverflowMenu — a page's `⋯` header button and the menu it opens.
 *
 * The review pages (People, Plates, later Scenes) keep ONE labelled primary
 * action in the header and put everything else here, each item an icon AND a
 * label: a row of six unlabelled glass discs was a set of glyphs the operator
 * had to learn, and the same glyph meant two different things on two pages.
 * One item id = one meaning on every page that offers it.
 *
 * Usage: `const overflow = useHeaderOverflowMenu(items)`, then put
 * `overflow.action` in the header's actions and render `overflow.menu`.
 */
import type { ViewInstance } from 'react-native'
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal, type LucideIcon } from '../../lib/icons.js'
import { MENU } from '../../theme/tokens.js'
import type { HeaderAction } from '../ScreenHeader.js'
import { AnchoredMenu } from './AnchoredMenu.js'
import type { AnchorRect } from './dropdown-placement.js'
import { MenuRow } from './MenuRow.js'

export interface OverflowMenuItem {
  readonly id: string
  readonly icon: LucideIcon
  readonly label: string
  readonly onPress: () => void
  /** Rendered but inert (a job of the same kind is already running). */
  readonly disabled?: boolean
  readonly testID?: string
}

/** The button's own face, for a menu that is not a plain `⋯` (the Cameras list options). */
export interface OverflowButtonFace {
  readonly icon?: LucideIcon
  readonly label?: string
  /** A dot on the closed button (see `HeaderAction.badge`). */
  readonly badge?: boolean
  readonly badgeTestID?: string
}

export interface HeaderOverflowMenu {
  readonly action: HeaderAction
  readonly menu: React.JSX.Element
}

/** Height of one `MenuRow`, for placing the menu before it is measured. */
const ROW_ESTIMATE = 48

export function useHeaderOverflowMenu(
  items: readonly OverflowMenuItem[],
  testID = 'header-overflow',
  face: OverflowButtonFace = {},
): HeaderOverflowMenu {
  const { t } = useTranslation()
  const ref = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  const action = useMemo<HeaderAction>(
    () => ({
      id: 'overflow',
      icon: face.icon ?? MoreHorizontal,
      label: face.label ?? t('v2.library.moreActions'),
      anchorRef: ref,
      active: open,
      testID,
      ...(face.badge === true ? { badge: true, badgeTestID: face.badgeTestID } : {}),
      onPress: () => {
        ref.current?.measureInWindow((x, y, width, height) => {
          setAnchor({ x, y, width, height })
          setOpen(true)
        })
      },
    }),
    [t, open, testID, face.icon, face.label, face.badge, face.badgeTestID],
  )

  const menu = (
    <AnchoredMenu
      visible={open}
      onRequestClose={close}
      anchor={anchor}
      align="end"
      fit
      estimatedHeight={items.length * ROW_ESTIMATE + 2 * MENU.inset}
    >
      {items.map((item) => (
        <View key={item.id} style={item.disabled === true ? styles.inert : null} pointerEvents={item.disabled === true ? 'none' : 'auto'}>
          <MenuRow
            icon={item.icon}
            label={item.label}
            testID={item.testID}
            onPress={() => {
              if (item.disabled === true) return
              close()
              item.onPress()
            }}
          />
        </View>
      ))}
    </AnchoredMenu>
  )

  return { action, menu }
}

const styles = StyleSheet.create({ inert: { opacity: 0.4 } })
