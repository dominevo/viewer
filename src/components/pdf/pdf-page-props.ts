/** The page that draws a PDF, as `PdfView` holds it. */
import type { PdfPagePort } from './pdf-handover.js'
import type { LockedPageProps } from '../locked-page/locked-page-props.js'

export interface PdfPageProps extends Omit<LockedPageProps, 'asset' | 'title' | 'onPort'> {
  /** The page is there to be written to; `null` when it goes away. */
  readonly onPort: (port: PdfPagePort | null) => void
}
