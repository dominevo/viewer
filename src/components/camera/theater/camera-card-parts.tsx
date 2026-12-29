/**
 * What Cameras puts into a card of the timeline: the picture of an event, the event menu a hold opens, and the
 * progress of the clip that is running. The card and the scroller are the Shell's and know none of the three.
 *
 * Module constants: the scroller memoises a card on them.
 */
import React from 'react'

import { targetFromEvent } from '../../../recording/event-download.js'
import type { ClusterCardParts } from '../../../timeline/ClusterCard.js'
import { EventActionMenu } from '../../events/EventActionMenu.js'
import { ClipRowProgress } from './ClipRowProgress.js'
import { EventThumb } from './EventThumb.js'

export const CAMERA_CARD_PARTS: Required<ClusterCardParts> = {
  renderThumb: ({ event, width, height }) => <EventThumb event={event} width={width} height={height} />,
  renderHoldMenu: ({ event, cameraName, visible, anchor, onClose, highlight }) => (
    <EventActionMenu
      visible={visible}
      target={targetFromEvent(event, cameraName)}
      anchor={anchor}
      onClose={onClose}
      highlight={highlight}
    />
  ),
  renderClipProgress: ({ playback, width }) => <ClipRowProgress playback={playback} width={width} />,
}
