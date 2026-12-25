/**
 * document-view — the scrolling column of pages. Only the pages near the screen exist (`pageWindow`); they are drawn one
 * at a time, the visible ones first, and a page that scrolls away gives its canvas back.
 */
import type { PdfDocumentProxy } from 'virtual:pdfjs'
import {
  anchorAt,
  anchorPoint,
  clampZoom,
  currentPage,
  layoutPages,
  maxZoomFor,
  pageWindow,
  stepZoom,
  type PageAnchor,
  type PageSize,
  type PdfLayout,
} from '../../shared/pdf/pdf-layout.js'
import { PDF_LIMITS } from '../../shared/pdf/pdf-limits.js'
import type { PdfPageMessage, PdfPageTexts } from '../../shared/pdf/pdf-messages.js'
import { PageView } from './page-view.js'

/** A pinch or a wheel moves the zoom many times a second; pages are drawn again once it rests. */
const SHARPEN_AFTER_MS = 160

export interface DocumentViewOptions {
  readonly document: PdfDocumentProxy
  readonly firstSize: PageSize
  readonly scroller: HTMLElement
  readonly holder: HTMLElement
  readonly texts: PdfPageTexts
  readonly links: boolean
  readonly post: (message: PdfPageMessage) => void
}

export class DocumentView {
  private sizes: readonly PageSize[]
  private layout: PdfLayout
  private texts: PdfPageTexts
  private zoom = 1
  private readonly views = new Map<number, PageView>()
  private drawing = false
  private again = false
  private sharpenAt = 0
  private lastView = ''

  constructor(private readonly options: DocumentViewOptions) {
    this.texts = options.texts
    this.sizes = Array.from({ length: options.document.numPages }, () => options.firstSize)
    this.layout = layoutPages(this.sizes, options.scroller.clientWidth, this.zoom)
    options.scroller.addEventListener('scroll', () => this.update(), { passive: true })
    new ResizeObserver(() => this.relayout(this.middle())).observe(options.scroller)
    this.apply()
  }

  setTexts(texts: PdfPageTexts): void {
    this.texts = texts
    this.lastView = ''
    this.update()
  }

  step(direction: 1 | -1): void {
    this.zoomTo(stepZoom(this.zoom, direction, this.maxZoom()))
  }

  get currentZoom(): number {
    return this.zoom
  }

  /** Zooms around a point of the view (its middle by default): what is under it stays under it. */
  zoomTo(zoom: number, x = this.options.scroller.clientWidth / 2, y = this.options.scroller.clientHeight / 2): void {
    const next = clampZoom(zoom, this.maxZoom())
    if (next === this.zoom) return
    this.zoom = next
    this.sharpenAt = performance.now() + SHARPEN_AFTER_MS
    this.relayout(this.pointAt(x, y))
  }

  private maxZoom(): number {
    return maxZoomFor(this.sizes, this.options.scroller.clientWidth)
  }

  private pointAt(x: number, y: number): { readonly anchor: PageAnchor; readonly x: number; readonly y: number } {
    const { scrollLeft, scrollTop } = this.options.scroller
    return { anchor: anchorAt(this.layout, scrollLeft + x, scrollTop + y), x, y }
  }

  /** What stays put when nobody pointed anywhere: the top edge, so that a document at its start stays there. */
  private middle(): { readonly anchor: PageAnchor; readonly x: number; readonly y: number } {
    return this.pointAt(this.options.scroller.clientWidth / 2, 0)
  }

  private relayout(point: { readonly anchor: PageAnchor; readonly x: number; readonly y: number }): void {
    const { scroller } = this.options
    const atStart = scroller.scrollTop === 0 && point.y === 0
    this.layout = layoutPages(this.sizes, scroller.clientWidth, this.zoom)
    this.apply()
    const target = anchorPoint(this.layout, point.anchor)
    scroller.scrollLeft = target.x - point.x
    if (!atStart) scroller.scrollTop = target.y - point.y
    this.update()
  }

  private apply(): void {
    this.options.holder.style.width = `${this.layout.width}px`
    this.options.holder.style.height = `${this.layout.height}px`
    this.update()
  }

  private label(index: number): string {
    return this.texts.page.replace('{{page}}', String(index + 1)).replace('{{pages}}', String(this.sizes.length))
  }

  private window(): ReturnType<typeof pageWindow> {
    return pageWindow(this.layout, this.options.scroller.scrollTop, this.options.scroller.clientHeight)
  }

  private update(): void {
    const { keep } = this.window()
    const kept = new Set(keep)
    for (const [index, view] of [...this.views]) {
      if (kept.has(index)) continue
      view.release()
      this.views.delete(index)
    }
    for (const index of [...keep].sort((a, b) => a - b)) {
      const box = this.layout.boxes[index]
      if (box === undefined) continue
      const view = this.views.get(index) ?? this.addView(index)
      view.place(box, this.label(index))
    }
    this.report()
    void this.drawAll()
  }

  /** Pages stay in reading order in the DOM, for a screen reader. */
  private addView(index: number): PageView {
    const view = new PageView({
      document: this.options.document,
      index,
      onSize: (at, size) => this.learnSize(at, size),
      ...(this.options.links ? { onLink: (url: string) => this.options.post({ t: 'link', url }) } : {}),
    })
    const next = [...this.views.keys()].filter((other) => other > index).sort((a, b) => a - b)[0]
    const before = next === undefined ? null : (this.views.get(next)?.element ?? null)
    this.options.holder.insertBefore(view.element, before)
    this.views.set(index, view)
    return view
  }

  private learnSize(index: number, size: PageSize): void {
    const known = this.sizes[index]
    if (known !== undefined && Math.abs(known.height / known.width - size.height / size.width) < 0.0005) return
    const point = this.middle()
    this.sizes = this.sizes.map((old, i) => (i === index ? size : old))
    this.relayout(point)
  }

  private report(): void {
    const { scroller } = this.options
    const page = currentPage(this.layout, scroller.scrollTop, scroller.clientHeight)
    const max = this.maxZoom()
    const message: PdfPageMessage = {
      t: 'view',
      page,
      canZoomIn: this.zoom < max - 0.01,
      canZoomOut: this.zoom > PDF_LIMITS.minZoom + 0.01,
    }
    const text = JSON.stringify(message)
    if (text === this.lastView) return
    this.lastView = text
    this.options.post(message)
  }

  private async drawAll(): Promise<void> {
    if (this.drawing) {
      this.again = true
      return
    }
    this.drawing = true
    try {
      do {
        this.again = false
        const wait = this.sharpenAt - performance.now()
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
        await this.drawWindow()
      } while (this.again)
    } finally {
      this.drawing = false
    }
  }

  private async drawWindow(): Promise<void> {
    const { keep } = this.window()
    for (const index of keep) {
      const view = this.views.get(index)
      if (view === undefined) continue
      try {
        await view.load()
        const box = this.layout.boxes[index]
        if (box !== undefined) await view.draw(box, keep.length)
      } catch (error) {
        if (error instanceof Error && error.name === 'RenderingCancelledException') continue
        view.fail(this.texts.pageFailed)
      }
      // The reader moved on or zoomed: start again from what is on the screen now.
      if (this.again) return
    }
  }
}
