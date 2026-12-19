/**
 * AccessoryIconSheet — pick a local icon for one accessory row: the shared `CatalogIconSheet`, titled with the device,
 * its default tile clearing the local pick so the precedence falls back to the admin's override, the role or the type.
 * One tap writes and closes: the pick is local and reversible, so a draft would be ceremony.
 */
import React, { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { AccessoryIconKey } from '../../../accessories/accessory-icon-keys.js'
import { CatalogIconSheet } from '../../ui/CatalogIconSheet.js'

export interface AccessoryIconSheetProps {
  readonly deviceLabel: string
  /** The operator's CURRENT local pick, or null when none (the row wears an
   *  inherited glyph). */
  readonly current: AccessoryIconKey | null
  readonly onPick: (key: AccessoryIconKey | null) => void
  readonly onClose: () => void
}

export const AccessoryIconSheet = memo(function AccessoryIconSheet({
  deviceLabel,
  current,
  onPick,
  onClose,
}: AccessoryIconSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <CatalogIconSheet
      title={t('v2.accessoryPanel.iconTitle', { device: deviceLabel })}
      defaultLabel={t('v2.accessoryPanel.iconDefault')}
      current={current}
      onPick={onPick}
      onClose={onClose}
    />
  )
})
