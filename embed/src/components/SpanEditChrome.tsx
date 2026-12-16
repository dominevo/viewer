/**
 * SpanEditChrome — what a tile wears while the operator sizes a Custom wall
 * in place (planning#1258).
 *
 * A dashed outline, the tile's current size, a button that always cycles to the
 * next size (so it works with two cameras and with no drag at all), and a corner
 * handle that snaps a drag to the nearest whole cell. The page never keeps the
 * size: a change is posted (`onResize`) when the finger lifts or the button is
 * pressed, and the host pushes the wall back.
 */
import { useRef, useState, type ReactNode } from 'react'
import type { CellSpan } from '../embed/grid-layout'
import { nextSpan, snapSpan, spanLabel } from '../embed/tile-spans'

interface SpanEditChromeProps {
  readonly span: CellSpan
  /** One cell of the wall along each axis, in CSS px (the cell's size / its span). */
  readonly trackW: number
  readonly trackH: number
  readonly cycleLabel: string
  readonly resizeLabel: string
  readonly onResize: (cw: number, ch: number) => void
}

export function SpanEditChrome({ span, trackW, trackH, cycleLabel, resizeLabel, onResize }: SpanEditChromeProps) {
  const drag = useRef<{ x: number; y: number; start: CellSpan } | null>(null)
  const [preview, setPreview] = useState<CellSpan | null>(null)
  const shown = preview ?? span

  const swallow = (e: { stopPropagation: () => void }): void => e.stopPropagation()

  return (
    <div
      data-span-edit="true"
      onClick={swallow}
      onPointerDown={swallow}
      style={{
        position: 'absolute',
        inset: 0,
        border: '2px dashed var(--cs-edit-accent)',
        boxSizing: 'border-box',
        pointerEvents: 'auto',
        touchAction: 'none',
      }}
    >
      {preview !== null ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: `${String((preview.cw / span.cw) * 100)}%`,
            height: `${String((preview.ch / span.ch) * 100)}%`,
            background: 'var(--cs-edit-wash)',
            border: '2px solid var(--cs-edit-accent)',
            boxSizing: 'border-box',
            pointerEvents: 'none',
          }}
        />
      ) : null}
      <span
        className="cs-chip"
        style={{
          position: 'absolute',
          left: 8,
          top: 8,
          padding: '2px 8px',
          borderRadius: 10,
          fontSize: 12,
          fontWeight: 600,
          pointerEvents: 'none',
        }}
      >
        {spanLabel(shown)}
      </span>
      <button
        type="button"
        aria-label={cycleLabel}
        className="cs-glass cs-glass-btn"
        onClick={(e) => {
          e.stopPropagation()
          const next = nextSpan(span)
          onResize(next.cw, next.ch)
        }}
        style={{
          position: 'absolute',
          left: 8,
          bottom: 8,
          width: 40,
          height: 40,
          borderRadius: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        <CycleIcon />
      </button>
      <HandleShell>
        <div
          role="separator"
          aria-label={resizeLabel}
          className="cs-glass"
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, start: span }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (d === null) return
            e.stopPropagation()
            const next = snapSpan(d.start, e.clientX - d.x, e.clientY - d.y, trackW, trackH)
            setPreview(next.cw === span.cw && next.ch === span.ch ? null : next)
          }}
          onPointerUp={(e) => {
            const d = drag.current
            drag.current = null
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
            const next = d === null ? null : snapSpan(d.start, e.clientX - d.x, e.clientY - d.y, trackW, trackH)
            setPreview(null)
            if (next !== null && (next.cw !== span.cw || next.ch !== span.ch)) onResize(next.cw, next.ch)
          }}
          onPointerCancel={() => {
            drag.current = null
            setPreview(null)
          }}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'nwse-resize',
            touchAction: 'none',
          }}
        >
          <CornerIcon />
        </div>
      </HandleShell>
    </div>
  )
}

/** The handle sits on the bottom-right corner, inside the outline. */
function HandleShell({ children }: { children: ReactNode }) {
  return <div style={{ position: 'absolute', right: 6, bottom: 6 }}>{children}</div>
}

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function CycleIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" {...stroke}>
      <rect x="3" y="3" width="8" height="8" rx="1" />
      <rect x="13" y="13" width="8" height="8" rx="1" />
      <path d="M14 7h6M17 4l3 3-3 3" />
    </svg>
  )
}

function CornerIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" {...stroke}>
      <path d="M21 15v6h-6M3 9V3h6M21 21L14 14M3 3l7 7" />
    </svg>
  )
}
