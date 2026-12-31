/**
 * EventActionMenu — "keep this event" over the TIMELINE: the menu behind a cluster pill's long press. The rows are
 * `useEventActionRows`, shared with the track detail's Download button (`EventDownloadMenu`).
 *
 * A card at every width, never a sheet: a sheet would cover the timeline it was opened from. It dims the page behind it,
 * and `highlight`, a copy of the pressed pill, is drawn above the dim.
 *
 * Mounted only while open (see the hook).
 */
import React from 'react'

import type { EventDownloadTarget } from '../../recording/event-download.js'
import { AnchoredMenu } from '../ui/AnchoredMenu.js'
import { useHeldWhileOpen } from '../ui/modal-close.js'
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
    >
      <EventActionRows target={held.target} onClose={held.onClose} />
    </AnchoredMenu>
  )
}

/** Inside the menu's window: it goes when the window is gone, so each opening reads the event's files afresh. */
function EventActionRows({ target, onClose }: Pick<EventActionMenuProps, 'target' | 'onClose'>): React.JSX.Element {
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
            if (row.keepOpen !== true) onClose()
            row.onPress()
          }}
        />
      ))}
    </>
  )
}
