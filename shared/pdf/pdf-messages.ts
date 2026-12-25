/**
 * pdf-messages — what the app and the page that draws a PDF say to each other. The page handles an untrusted file, so
 * everything it says is checked here, field by field, before the app acts on it; an unknown or malformed message is `null`.
 * Messages are JSON text, but for the file itself on the web (`ArrayBuffer`, handed over without a copy).
 */
import { PDF_LIMITS } from './pdf-limits.js'
import { openableLink } from './pdf-links.js'

export interface PdfPageColors {
  /** Around the pages. */
  readonly surround: string
  /** A page that is not drawn yet. */
  readonly paper: string
  /** Under the edge of a page. */
  readonly shadow: string
  /** A page that could not be drawn: its line of text. */
  readonly note: string
}

export interface PdfPageTexts {
  /** `{{page}}` and `{{pages}}` are filled in by the page. */
  readonly page: string
  readonly pageFailed: string
  readonly document: string
}

/** App to page. */
export type PdfHostMessage =
  | { readonly t: 'init'; readonly colors: PdfPageColors; readonly texts: PdfPageTexts; readonly links: boolean }
  | { readonly t: 'look'; readonly colors: PdfPageColors; readonly texts: PdfPageTexts }
  /** The file follows in parts, in order (phone). */
  | { readonly t: 'file'; readonly size: number }
  | { readonly t: 'part'; readonly at: number; readonly b64: string }
  | { readonly t: 'zoom'; readonly step: 1 | -1 }

export type PdfPageFailure = 'damaged' | 'password' | 'tooManyPages' | 'failed'
const PAGE_FAILURES: readonly PdfPageFailure[] = ['damaged', 'password', 'tooManyPages', 'failed']

/** Page to app. */
export type PdfPageMessage =
  | { readonly t: 'hello' }
  /** Bytes received so far: the next part may come. */
  | { readonly t: 'got'; readonly bytes: number }
  | { readonly t: 'opened'; readonly pages: number }
  | { readonly t: 'view'; readonly page: number; readonly canZoomIn: boolean; readonly canZoomOut: boolean }
  | { readonly t: 'failed'; readonly why: PdfPageFailure }
  | { readonly t: 'link'; readonly url: string }

/** Longest message the app reads from the page: a link is the longest honest one. */
const MAX_MESSAGE_LENGTH = 8_192

function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null
}

function parseObject(raw: unknown): object | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH) return null
  try {
    const value: unknown = JSON.parse(raw)
    return typeof value === 'object' && value !== null ? value : null
  } catch {
    return null
  }
}

export function parsePageMessage(raw: unknown): PdfPageMessage | null {
  const message = parseObject(raw)
  if (message === null) return null
  const field = (name: string): unknown => (Object.hasOwn(message, name) ? Reflect.get(message, name) : undefined)
  switch (field('t')) {
    case 'hello':
      return { t: 'hello' }
    case 'got': {
      const bytes = whole(field('bytes'), 0, Number.MAX_SAFE_INTEGER)
      return bytes === null ? null : { t: 'got', bytes }
    }
    case 'opened': {
      const pages = whole(field('pages'), 1, PDF_LIMITS.maxPages)
      return pages === null ? null : { t: 'opened', pages }
    }
    case 'view': {
      const page = whole(field('page'), 1, PDF_LIMITS.maxPages)
      const canZoomIn = field('canZoomIn')
      const canZoomOut = field('canZoomOut')
      if (page === null || typeof canZoomIn !== 'boolean' || typeof canZoomOut !== 'boolean') return null
      return { t: 'view', page, canZoomIn, canZoomOut }
    }
    case 'failed': {
      const why = PAGE_FAILURES.find((known) => known === field('why'))
      return why === undefined ? null : { t: 'failed', why }
    }
    case 'link': {
      const url = openableLink(field('url'))
      return url === null ? null : { t: 'link', url }
    }
    default:
      return null
  }
}
