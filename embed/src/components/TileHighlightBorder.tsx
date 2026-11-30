/**
 * TileHighlightBorder — the coloured frame a camera draws while a trigger
 * (motion, audio, detection) holds. Mounted by the single view and by a wall
 * tile, so the colours, the width and the compositing are one thing: the
 * promotion to its own GPU layer is what keeps it ABOVE the WebKit video layer.
 */
import type { ReactElement } from 'react'
import type { GridHighlightConfig } from '../embed/embed-grid-config'
import { highlightFallback, type HighlightType } from '../embed/use-tile-highlight'
import { usePaletteView } from '../../../shared/palette'

export function TileHighlightBorder({
  type,
  highlight,
}: {
  readonly type: HighlightType
  readonly highlight: GridHighlightConfig | undefined
}): ReactElement | null {
  const kindPalette = usePaletteView()
  if (type === null) return null
  const ap = highlight?.appearance
  const color =
    type === 'motion'
      ? (ap?.motionColor ?? highlightFallback('motion', kindPalette))
      : type === 'audio'
        ? (ap?.audioColor ?? highlightFallback('audio', kindPalette))
        : (ap?.detectionColor ?? highlightFallback('detection', kindPalette))
  const width = ap?.thickness ?? 3
  return (
    <div
      data-testid="tile-highlight-border"
      style={{
        position: 'absolute',
        inset: 0,
        border: `${width}px solid ${color}`,
        boxShadow: `inset 0 0 12px ${color}`,
        pointerEvents: 'none',
        // GPU-promote so it composites ABOVE the WebKit video layer.
        transform: 'translateZ(0)',
      }}
    />
  )
}
