/**
 * pdf-layout — where every page of a PDF sits, which ones have a canvas, and how fine it is. Pure: the page that
 * draws (`embed/pdf/`) asks, and the specs run it without a browser. Lengths are CSS pixels.
 */
import { PDF_LIMITS } from './pdf-limits.js'

export interface PageSize {
  readonly width: number
  readonly height: number
}

export interface PageBox extends PageSize {
  readonly top: number
  readonly left: number
}

export interface PdfLayout {
  readonly boxes: readonly PageBox[]
  readonly width: number
  readonly height: number
}

/** Space around the pages and between them (`SPACING.xl` and `SPACING.lg`, as in the drawing). */
export const PDF_PADDING = 16
export const PDF_GAP = 12
/** The widest a page is at zoom 1; a phone's page takes the width it has. */
export const PDF_MAX_PAGE_WIDTH = 720

/** Zoom steps of the two buttons; a pinch may stop between them. */
export const ZOOM_STEPS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]

/** Every page takes the same width, whatever its own format; its height follows. */
export function layoutPages(sizes: readonly PageSize[], viewportWidth: number, zoom: number): PdfLayout {
  const fit = Math.max(1, Math.min(viewportWidth - PDF_PADDING * 2, PDF_MAX_PAGE_WIDTH))
  const width = fit * zoom
  const contentWidth = Math.max(viewportWidth, width + PDF_PADDING * 2)
  const left = (contentWidth - width) / 2
  const boxes: PageBox[] = []
  let top = PDF_PADDING
  for (const size of sizes) {
    const height = (width * size.height) / size.width
    boxes.push({ top, left, width, height })
    top += height + PDF_GAP
  }
  const height = boxes.length === 0 ? 0 : top - PDF_GAP + PDF_PADDING
  return { boxes, width: contentWidth, height }
}

/** A size a page may claim is untrusted: nothing, or a strip a thousand times longer than wide, becomes A4. */
export function safePageSize(size: PageSize): PageSize {
  const ratio = size.height / size.width
  const usable = Number.isFinite(ratio) && size.width > 0 && ratio >= 0.02 && ratio <= 50
  return usable ? size : { width: 210, height: 297 }
}

/** The first page whose lower edge is under `y` (the last one when none is). */
export function pageAt(layout: PdfLayout, y: number): number {
  let low = 0
  let high = layout.boxes.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    const box = layout.boxes[mid]
    if (box !== undefined && box.top + box.height <= y) low = mid + 1
    else high = mid
  }
  return Math.max(0, low)
}

function visibleHeight(box: PageBox, scrollTop: number, viewportHeight: number): number {
  return Math.min(box.top + box.height, scrollTop + viewportHeight) - Math.max(box.top, scrollTop)
}

export interface PageWindow {
  readonly visible: readonly number[]
  /** The pages that keep a canvas, in the order to draw them: the visible ones, then the next and the one before. */
  readonly keep: readonly number[]
}

/** Which pages are drawn at this scroll position; every other one gives its memory back. */
export function pageWindow(layout: PdfLayout, scrollTop: number, viewportHeight: number): PageWindow {
  const count = layout.boxes.length
  if (count === 0) return { visible: [], keep: [] }
  const visible: number[] = []
  for (let i = pageAt(layout, scrollTop); i < count; i++) {
    const box = layout.boxes[i]
    if (box === undefined || box.top >= scrollTop + viewportHeight) break
    visible.push(i)
  }
  const first = visible[0] ?? pageAt(layout, scrollTop)
  const last = visible[visible.length - 1] ?? first
  const near = [last + 1, first - 1].filter((i) => i >= 0 && i < count)
  const keep = [...new Set([...(visible.length === 0 ? [first] : visible), ...near])]
  return { visible, keep: keep.slice(0, PDF_LIMITS.maxDrawnPages) }
}

/** The page the counter names (from 1): the one most in view; at the very end, the last. */
export function currentPage(layout: PdfLayout, scrollTop: number, viewportHeight: number): number {
  const count = layout.boxes.length
  if (count === 0) return 0
  if (scrollTop > 0 && scrollTop + viewportHeight >= layout.height - 1) return count
  const { visible } = pageWindow(layout, scrollTop, viewportHeight)
  let best = visible[0] ?? pageAt(layout, scrollTop)
  let bestShare = -1
  for (const i of visible) {
    const box = layout.boxes[i]
    if (box === undefined) continue
    const share = visibleHeight(box, scrollTop, viewportHeight) / Math.min(box.height, viewportHeight)
    if (share > bestShare + 0.001) {
      best = i
      bestShare = share
    }
  }
  return best + 1
}

/** Device pixels per CSS pixel of a page's canvas: the screen's own, less when that would take too much memory. */
export function canvasScale(box: PageSize, devicePixelRatio: number, drawnPages: number): number {
  const area = Math.max(1, box.width * box.height)
  const budget = Math.min(PDF_LIMITS.maxPagePixels, PDF_LIMITS.maxTotalPixels / Math.max(1, drawnPages))
  return Math.min(devicePixelRatio, Math.sqrt(budget / area), PDF_LIMITS.maxCanvasSide / Math.max(box.width, box.height, 1))
}

/** The largest zoom that keeps the whole document inside what a browser can lay out. */
export function maxZoomFor(sizes: readonly PageSize[], viewportWidth: number): number {
  const { height } = layoutPages(sizes, viewportWidth, 1)
  return Math.max(PDF_LIMITS.minZoom, Math.min(PDF_LIMITS.maxZoom, PDF_LIMITS.maxContentHeight / Math.max(1, height)))
}

export function clampZoom(zoom: number, max: number): number {
  return Number.isFinite(zoom) ? Math.min(max, Math.max(PDF_LIMITS.minZoom, zoom)) : 1
}

/** The next step of the zoom buttons from wherever a pinch left it. */
export function stepZoom(zoom: number, direction: 1 | -1, max: number): number {
  const next =
    direction === 1 ? ZOOM_STEPS.find((step) => step > zoom + 0.01) : [...ZOOM_STEPS].reverse().find((step) => step < zoom - 0.01)
  return clampZoom(next ?? zoom, max)
}

/** A point of the document that must stay still while the layout under it changes. */
export interface PageAnchor {
  readonly page: number
  /** Shares of the page's height and width; outside 0..1 beside the page. */
  readonly y: number
  readonly x: number
}

export function anchorAt(layout: PdfLayout, x: number, y: number): PageAnchor {
  const page = pageAt(layout, y)
  const box = layout.boxes[page]
  if (box === undefined) return { page: 0, y: 0, x: 0 }
  return { page, y: (y - box.top) / box.height, x: (x - box.left) / box.width }
}

export function anchorPoint(layout: PdfLayout, anchor: PageAnchor): { readonly x: number; readonly y: number } {
  const box = layout.boxes[anchor.page]
  if (box === undefined) return { x: 0, y: 0 }
  return { x: box.left + anchor.x * box.width, y: box.top + anchor.y * box.height }
}
