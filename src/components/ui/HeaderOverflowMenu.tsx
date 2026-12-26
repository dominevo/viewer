/**
 * HeaderOverflowMenu — a page's `⋯` header button and the menu it opens.
 *
 * The review pages (People, Plates, later Scenes) keep ONE labelled primary
 * action in the header and put everything else here, each item an icon AND a
 * label: a row of six unlabelled glass discs was a set of glyphs the operator
 * had to learn, and the same glyph meant two different things on two pages.
 * One item id = one meaning on every page that offers it.
 *
 * How the menu opens (a sheet on a phone, a card on the button elsewhere) is `RowsMenu`'s.
 *
 * Usage: `const overflow = useHeaderOverflowMenu(items)`, then put
 * `overflow.action` in the header's actions and render `overflow.menu`.
 */
import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal, type LucideIcon } from '../../lib/icons.js'
import type { HeaderAction } from '../ScreenHeader.js'
import { RowsMenu } from './RowsMenu.js'
import { useMenuAnchor } from './use-menu-anchor.js'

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

export function useHeaderOverflowMenu(
  items: readonly OverflowMenuItem[],
  testID = 'header-overflow',
  face: OverflowButtonFace = {},
): HeaderOverflowMenu {
  const { t } = useTranslation()
  const { ref, anchor, visible, show, onClose } = useMenuAnchor()
  const label = face.label ?? t('v2.library.moreActions')

  const action = useMemo<HeaderAction>(
    () => ({
      id: 'overflow',
      icon: face.icon ?? MoreHorizontal,
      label,
      anchorRef: ref,
      active: visible,
      testID,
      ...(face.badge === true ? { badge: true, badgeTestID: face.badgeTestID } : {}),
      onPress: show,
    }),
    [label, ref, visible, show, testID, face.icon, face.badge, face.badgeTestID],
  )

  return { action, menu: <RowsMenu visible={visible} onClose={onClose} label={label} rows={items} anchor={anchor} /> }
}
