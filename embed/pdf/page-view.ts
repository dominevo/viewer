/**
 * page-view — one page on the screen while it is near it: an empty sheet at once, then its canvas, then its text and links.
 * `release` gives everything back (a canvas keeps its memory until its size is zero, whatever the DOM says).
 */
import type { PdfDocumentProxy, PdfPageProxy, PdfRenderTask } from 'virtual:pdfjs'
import { canvasScale, safePageSize, type PageBox, type PageSize } from '../../shared/pdf/pdf-layout.js'
import { linkSpots, readPageText } from './page-extras.js'

export interface PageViewOptions {
  readonly document: PdfDocumentProxy
  /** From 0. */
  readonly index: number
  readonly onSize: (index: number, size: PageSize) => void
  /** Absent: links stay off. */
  readonly onLink?: (url: string) => void
}

function dropCanvas(canvas: HTMLCanvasElement | null): void {
  if (canvas === null) return
  canvas.width = 0
  canvas.height = 0
  canvas.remove()
}

export class PageView {
  readonly element = document.createElement('div')
  private page: PdfPageProxy | null = null
  private canvas: HTMLCanvasElement | null = null
  private task: PdfRenderTask | null = null
  private drawnWidth = 0
  private extras = false
  private released = false
  private failed = false

  constructor(private readonly options: PageViewOptions) {
    this.element.className = 'page'
    this.element.setAttribute('role', 'group')
  }

  place(box: PageBox, label: string): void {
    const { style } = this.element
    style.left = `${box.left}px`
    style.top = `${box.top}px`
    style.width = `${box.width}px`
    style.height = `${box.height}px`
    this.element.setAttribute('aria-label', label)
  }

  /** Learns the page's own size; the layout moves if it is not the one assumed. */
  async load(): Promise<void> {
    if (this.page !== null || this.failed) return
    const page = await this.options.document.getPage(this.options.index + 1)
    if (this.released) {
      page.cleanup()
      return
    }
    this.page = page
    const { width, height } = page.getViewport({ scale: 1 })
    this.options.onSize(this.options.index, safePageSize({ width, height }))
  }

  /** Draws at this size unless it is already drawn at it. The old picture stays, stretched, until the new one is ready. */
  async draw(box: PageBox, drawnPages: number): Promise<void> {
    const page = this.page
    if (page === null || this.released || this.failed) return
    const scale = canvasScale(box, window.devicePixelRatio, drawnPages)
    const width = Math.max(1, Math.floor(box.width * scale))
    if (this.drawnWidth === width) return
    const natural = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: width / natural.width })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.max(1, Math.floor(Math.min(viewport.height, box.height * scale)))
    canvas.setAttribute('aria-hidden', 'true')
    const task = page.render({ canvas, viewport })
    this.task = task
    try {
      await task.promise
    } catch (error) {
      dropCanvas(canvas)
      throw error
    } finally {
      if (this.task === task) this.task = null
    }
    if (this.released) {
      dropCanvas(canvas)
      return
    }
    dropCanvas(this.canvas)
    this.canvas = canvas
    this.drawnWidth = width
    this.element.prepend(canvas)
    await this.addExtras(page)
  }

  private async addExtras(page: PdfPageProxy): Promise<void> {
    if (this.extras) return
    this.extras = true
    const { onLink } = this.options
    const text = document.createElement('div')
    text.className = 'text'
    // The picture is there already: what goes wrong here costs the words or the links of this page, not the page.
    const missing = (what: string) => (error: unknown): void => console.warn(`pdf page ${this.options.index + 1}: no ${what}`, error)
    await readPageText(page).then((words) => {
      text.textContent = words
    }, missing('text'))
    const spots = onLink === undefined ? [] : await linkSpots(page, onLink).catch(missing('links'))
    if (!this.released) this.element.append(text, ...(spots ?? []))
  }

  /** This one page cannot be drawn; the others go on. */
  fail(note: string): void {
    if (this.canvas !== null || this.released) return
    this.failed = true
    const line = document.createElement('div')
    line.className = 'note'
    line.textContent = note
    this.element.replaceChildren(line)
  }

  cancel(): void {
    this.task?.cancel()
  }

  release(): void {
    this.released = true
    this.cancel()
    dropCanvas(this.canvas)
    this.canvas = null
    this.element.remove()
    this.page?.cleanup()
    this.page = null
  }
}
