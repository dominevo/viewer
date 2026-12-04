/**
 * The Cameras list's options menu — appearance, the reel filter, edit list — as ONE action of
 * the shell's top bar (planning#915 S5c), where a floating speed-dial used to sit. The menu is
 * the shared anchored one (`useHeaderOverflowMenu`), anchored to the bar's button; the button
 * carries a dot while the reel filter is narrowed, because a closed menu cannot explain a short
 * strip.
 */
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ListFilter, ListOrdered, Settings2, SlidersHorizontal } from '../../lib/icons.js'
import type { ReelFilterCondition } from '../../store/reel-filter-store.js'
import { REEL_FILTER_DOT_TEST_ID } from '../events/track/reel-layout.js'
import { useHeaderOverflowMenu, type HeaderOverflowMenu } from '../ui/HeaderOverflowMenu.js'

export const CAMERAS_LIST_MENU_TEST_ID = 'cameras-list-menu'

export interface CamerasListMenuProps {
  readonly reelCondition: ReelFilterCondition
  readonly onAppearance: () => void
  readonly onReelFilter: () => void
  readonly onEditList: () => void
}

export function useCamerasListMenu({
  reelCondition,
  onAppearance,
  onReelFilter,
  onEditList,
}: CamerasListMenuProps): HeaderOverflowMenu {
  const { t } = useTranslation()
  const reelNarrowed = reelCondition.kind !== 'all'
  const reelSuffix =
    reelCondition.kind === 'all'
      ? t('v2.events.all', 'All')
      : reelCondition.kind === 'default'
        ? t('v2.cameras.reelFilterDefaultTag', 'Detections')
        : t('v2.cameras.reelFilterCountTag', '{{count}} types', { count: reelCondition.count })
  const items = useMemo(
    () => [
      {
        id: 'appearance',
        icon: SlidersHorizontal,
        label: t('v2.cameras.appearance'),
        onPress: onAppearance,
        testID: `${CAMERAS_LIST_MENU_TEST_ID}-appearance`,
      },
      {
        id: 'reel',
        icon: ListFilter,
        label: reelSuffix,
        onPress: onReelFilter,
        testID: `${CAMERAS_LIST_MENU_TEST_ID}-reel`,
      },
      {
        id: 'edit',
        icon: ListOrdered,
        label: t('v2.cameras.editList'),
        onPress: onEditList,
        testID: `${CAMERAS_LIST_MENU_TEST_ID}-edit`,
      },
    ],
    [t, reelSuffix, onAppearance, onReelFilter, onEditList],
  )
  return useHeaderOverflowMenu(items, CAMERAS_LIST_MENU_TEST_ID, {
    icon: Settings2,
    label: t('v2.cameras.listOptions'),
    badge: reelNarrowed,
    badgeTestID: REEL_FILTER_DOT_TEST_ID,
  })
}
