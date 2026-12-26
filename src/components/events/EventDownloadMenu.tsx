/**
 * EventDownloadMenu — the menu of the track detail's Download button: the shared rows (`useEventActionRows`) in the app's
 * menu of rows. A still keeps the menu up until it is handed over. Mounted only while open (see the hook).
 */
import React from 'react'
import { useTranslation } from 'react-i18next'

import type { EventDownloadTarget } from '../../recording/event-download.js'
import type { AnchorRect } from '../ui/dropdown-placement.js'
import { RowsMenu } from '../ui/RowsMenu.js'
import { useEventActionRows } from './use-event-action-rows.js'

export interface EventDownloadMenuProps {
  readonly visible: boolean
  readonly target: EventDownloadTarget
  /** The Download button's box. */
  readonly anchor: AnchorRect | null
  readonly onClose: () => void
}

export function EventDownloadMenu(props: EventDownloadMenuProps): React.JSX.Element | null {
  if (!props.visible) return null
  return <OpenEventDownloadMenu {...props} />
}

function OpenEventDownloadMenu({ target, anchor, onClose }: EventDownloadMenuProps): React.JSX.Element {
  const { t } = useTranslation()
  const rows = useEventActionRows(target, onClose)
  return <RowsMenu visible onClose={onClose} label={t('v2.eventMenu.open')} anchor={anchor} align="start" rows={rows} testID="event-download-menu" />
}
