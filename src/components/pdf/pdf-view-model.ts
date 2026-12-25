/** pdf-view-model — the states of the PDF view and what moves it from one to the next. Pure. */
import type { PdfPageFailure, PdfPageMessage } from '../../../shared/pdf/pdf-messages.js'

export type PdfFailure =
  | { readonly why: 'damaged' | 'password' | 'tooManyPages' | 'failed' }
  | { readonly why: 'tooLarge'; readonly size: number | null; readonly limit: number }
  /** The file did not arrive. `reason` is the hub's word for it, when it gave one. */
  | { readonly why: 'unreachable'; readonly status: number | null; readonly reason: string | null }

export type PdfViewState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'open'; readonly pages: number; readonly page: number; readonly canZoomIn: boolean; readonly canZoomOut: boolean }
  | { readonly kind: 'failed'; readonly failure: PdfFailure }

export const PDF_LOADING: PdfViewState = { kind: 'loading' }

export type PdfViewEvent = { readonly t: 'start' } | { readonly t: 'fail'; readonly failure: PdfFailure } | PdfPageMessage

function pageFailure(why: PdfPageFailure): PdfViewState {
  return { kind: 'failed', failure: { why } }
}

export function nextPdfState(state: PdfViewState, event: PdfViewEvent): PdfViewState {
  switch (event.t) {
    case 'start':
      return PDF_LOADING
    case 'fail':
      return { kind: 'failed', failure: event.failure }
    case 'opened':
      return state.kind === 'loading' ? { kind: 'open', pages: event.pages, page: 1, canZoomIn: true, canZoomOut: true } : state
    case 'view':
      return state.kind === 'open'
        ? { ...state, page: Math.min(event.page, state.pages), canZoomIn: event.canZoomIn, canZoomOut: event.canZoomOut }
        : state
    case 'failed':
      return state.kind === 'loading' ? pageFailure(event.why) : state
    default:
      return state
  }
}

/** Trying again can help when the file did not arrive or the page did not start; a damaged file stays damaged. */
export function mayRetry(failure: PdfFailure): boolean {
  return failure.why === 'unreachable' || failure.why === 'failed'
}
