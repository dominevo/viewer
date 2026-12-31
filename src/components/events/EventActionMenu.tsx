/**
 * EventActionMenu — "keep this event" over the TIMELINE: the menu behind a cluster pill's long press. The rows are
 * `useEventActionRows`, shared with the track detail's Download button (`EventDownloadMenu`).
 *
 * A card at every width, never a sheet: a sheet would cover the timeline it was opened from. It dims the page behind it,
 * and `highlight`, a copy of the pressed pill, is drawn above the dim.
 *
 * Mounted only while open (see the hook).
 */
import React, { useEffect } from 'react'

import type { EventDownloadTarget } from '../../recording/event-download.js'
import { AnchoredMenu } from '../ui/AnchoredMenu.js'
import { useAfterClose, useHeldWhileOpen, type AfterClose } from '../ui/modal-close.js'
import type { AnchorRect } from '../ui/dropdown-placement.js'
import { MenuRow } from '../ui/MenuRow.js'
import { useEventActionRows } from './use-event-action-rows.js'

const MENU_WIDTH = 230
/** Three rows, for placing the menu before it is measured. */
const MENU_HEIGHT = 3 * 48 + 8

export interface EventActionMenuProps {
  readonly visible: boolean
  readonly target: EventDownloadTarget
  readonly anchor: AnchorRect | null
  readonly onClose: () => void
  readonly highlight: React.ReactNode
}

export function EventActionMenu(props: EventActionMenuProps): React.JSX.Element | null {
  // Mounted from the first opening: the menu closes its Modal instead of leaving the tree with it on screen.
  const held = useHeldWhileOpen(props, props.visible)
  // A pick that closes the menu starts once its window is gone (planning#1777): it may present a notice.
  const after = useAfterClose()
  const { drop } = after
  useEffect(() => {
    if (props.visible) drop()
  }, [props.visible, drop])
  if (held === null) return null
  return (
    <AnchoredMenu
      visible={props.visible}
      onRequestClose={held.onClose}
      anchor={held.anchor}
      width={MENU_WIDTH}
      estimatedHeight={MENU_HEIGHT}
      scrim
      highlight={held.highlight}
      onClosed={after.run}
    >
      <EventActionRows target={held.target} onClose={held.onClose} closeThen={after.closeThen} />
    </AnchoredMenu>
  )
}

/** Inside the menu's window: it goes when the window is gone, so each opening reads the event's files afresh. */
type EventActionRowsProps = Pick<EventActionMenuProps, 'target' | 'onClose'> & Pick<AfterClose, 'closeThen'>

function EventActionRows({ target, onClose, closeThen }: EventActionRowsProps): React.JSX.Element {
  const rows = useEventActionRows(target, onClose)
  return (
    <>
      {rows.map((row) => (
        <MenuRow
          key={row.id}
          testID={row.testID}
          icon={row.icon}
          label={row.label}
          disabled={row.disabled}
          onPress={() => {
            if (row.keepOpen === true) row.onPress()
            else closeThen(onClose, row.onPress)
          }}
        />
      ))}
    </>
  )
}
