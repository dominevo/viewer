/**
 * The Cameras list's options menu — appearance, edit list — as ONE action of
 * the shell's top bar (planning#915 S5c), where a floating speed-dial used to sit. The menu is
 * the shared anchored one (`useHeaderOverflowMenu`), anchored to the bar's button. The reel
 * filter is a chip of the filter bar (`CameraLocationBar`), not an entry here.
 */
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ListOrdered, Settings2, SlidersHorizontal } from '../../lib/icons.js'
import { useHeaderOverflowMenu, type HeaderOverflowMenu } from '../ui/HeaderOverflowMenu.js'

export const CAMERAS_LIST_MENU_TEST_ID = 'cameras-list-menu'

export interface CamerasListMenuProps {
  readonly onAppearance: () => void
  readonly onEditList: () => void
}

export function useCamerasListMenu({
  onAppearance,
  onEditList,
}: CamerasListMenuProps): HeaderOverflowMenu {
  const { t } = useTranslation()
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
        id: 'edit',
        icon: ListOrdered,
        label: t('v2.cameras.editList'),
        onPress: onEditList,
        testID: `${CAMERAS_LIST_MENU_TEST_ID}-edit`,
      },
    ],
    [t, onAppearance, onEditList],
  )
  return useHeaderOverflowMenu(items, CAMERAS_LIST_MENU_TEST_ID, {
    icon: Settings2,
    label: t('v2.cameras.listOptions'),
  })
}
