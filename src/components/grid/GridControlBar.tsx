/**
 * GridControlBar — the grid's control surface.
 *
 * Composes `FloatingControlBar` with the wall's descriptors
 * (`grid-control-actions`). Purely presentational: renders state, emits intent
 * via callbacks.
 *
 * TWO hosts, one bar. The grid page (saved or `/grid/adhoc`) overlays it on the
 * wall as a rail or a bar (`placement`) and auto-hides it; camera-detail's wall
 * (`WorkspaceStage`) docks it under the cells. Back is a page-only control — a
 * host that has no page of its own does not pass it and no button is drawn — and
 * the page's title is not in the bar at all: a rail cannot carry it and a phone
 * has no room.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { FloatingControlBar } from '../camera/FloatingControlBar.js'
import { buildGridControlActions, type GridActionsInput } from './grid-control-actions.js'
import type { ToolbarAnchor, ToolbarPlacement } from '../../grid/grid-toolbar-placement.js'

export interface GridControlBarProps extends GridActionsInput {
  /** Leave the page. Absent ⇒ no back button (camera-detail has its own). */
  readonly onBack?: () => void
  /** The open popover, owned by the SCREEN — see `grid/panel-dismiss`: a tap on
   *  the wall has to be able to close it, and the bar cannot see that tap. */
  readonly panelKey: string | null
  readonly onPanelKey: (key: string | null) => void
  /** In its host's row instead of floating — see `FloatingControlBar`. */
  readonly docked?: boolean
  /** Edge, axis and offset of the floating bar. */
  readonly placement?: ToolbarPlacement
  /** The bar was dragged and dropped: the side and where along it. */
  readonly onMoveToolbar?: (position: ToolbarAnchor['position'], offset: number) => void
  /** The bar opened or collapsed to its handle (see `FloatingControlBar`). */
  readonly onExpandedChange?: (expanded: boolean) => void
}

export function GridControlBar({
  onBack,
  panelKey,
  onPanelKey,
  docked,
  placement,
  onMoveToolbar,
  onExpandedChange,
  ...input
}: GridControlBarProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const actions = buildGridControlActions(input, t, colors)

  return (
    <FloatingControlBar
      onBack={onBack}
      backTip={t('v2.gridBar.back')}
      docked={docked}
      actions={actions}
      hideTip={t('v2.gridBar.hide')}
      showTip={t('v2.gridBar.show')}
      panelKey={panelKey}
      onPanelKey={onPanelKey}
      placement={placement}
      onMove={onMoveToolbar}
      onExpandedChange={onExpandedChange}
    />
  )
}
