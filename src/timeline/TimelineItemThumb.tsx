/** The picture of a `Timeline` item when its consumer draws none: the still the item names, else its kind's glyph. */
import React from 'react'

import type { ClusterCardThumbArgs } from './ClusterCard.js'
import { KindGlyphThumb } from './thumb-frame.js'
import { useStillPicture } from './use-still-picture.js'

function TimelineItemThumb({ event, width, height }: ClusterCardThumbArgs): React.JSX.Element {
  const still = useStillPicture({
    thumbnailUrl: event.thumbnailUrl,
    thumbnailMintUrl: event.thumbnailMintUrl,
    className: event.className,
    width,
    height,
  })
  return still ?? <KindGlyphThumb className={event.className} width={width} height={height} />
}

export function renderItemThumb(args: ClusterCardThumbArgs): React.JSX.Element {
  return <TimelineItemThumb {...args} />
}
