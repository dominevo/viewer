/** page-extras — what lies over a drawn page: its text for a screen reader, and the web links that may be tapped. */
import type { PdfPageProxy } from 'virtual:pdfjs'
import { PDF_LIMITS } from '../../shared/pdf/pdf-limits.js'
import { openableLink } from '../../shared/pdf/pdf-links.js'

/** The page's words, as text and never as markup. */
export async function readPageText(page: PdfPageProxy): Promise<string> {
  const { items } = await page.getTextContent()
  let text = ''
  for (const item of items) {
    const piece: unknown = Reflect.get(item, 'str')
    if (typeof piece === 'string') text += Reflect.get(item, 'hasEOL') === true ? `${piece}\n` : `${piece} `
    if (text.length >= PDF_LIMITS.maxPageTextChars) break
  }
  return text.slice(0, PDF_LIMITS.maxPageTextChars)
}

function numbers(value: unknown): readonly number[] | null {
  return Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === 'number' && Number.isFinite(n)) ? value : null
}

/** One tappable spot per http(s) link. It has no `href`: a tap only tells the app, which decides. */
export async function linkSpots(page: PdfPageProxy, onLink: (url: string) => void): Promise<readonly HTMLElement[]> {
  const viewport = page.getViewport({ scale: 1 })
  const spots: HTMLElement[] = []
  for (const annotation of await page.getAnnotations({ intent: 'display' })) {
    const url = Reflect.get(annotation, 'subtype') === 'Link' ? openableLink(Reflect.get(annotation, 'url')) : null
    const rect = numbers(Reflect.get(annotation, 'rect'))
    if (url === null || rect === null) continue
    const [left = 0, bottom = 0, right = 0, top = 0] = rect
    const [x1 = 0, y1 = 0] = viewport.convertToViewportPoint(left, bottom)
    const [x2 = 0, y2 = 0] = viewport.convertToViewportPoint(right, top)
    const spot = document.createElement('a')
    spot.setAttribute('role', 'link')
    spot.setAttribute('aria-label', url)
    spot.tabIndex = 0
    spot.style.left = `${(Math.min(x1, x2) / viewport.width) * 100}%`
    spot.style.top = `${(Math.min(y1, y2) / viewport.height) * 100}%`
    spot.style.width = `${(Math.abs(x2 - x1) / viewport.width) * 100}%`
    spot.style.height = `${(Math.abs(y2 - y1) / viewport.height) * 100}%`
    spot.addEventListener('click', (event) => {
      if (event.isTrusted) onLink(url)
    })
    spot.addEventListener('keydown', (event) => {
      if (event.isTrusted && event.key === 'Enter') onLink(url)
    })
    spots.push(spot)
  }
  return spots
}
