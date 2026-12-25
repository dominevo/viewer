/** The surface that shows the bundled page: a WebView on a phone (`PdfPage.tsx`), a sandboxed frame on the web (`PdfPage.web.tsx`). */
import type { PdfPagePort } from './pdf-handover.js'

export interface PdfPageProps {
  /** The page is there to be written to; `null` when it goes away. */
  readonly onPort: (port: PdfPagePort | null) => void
  /** What the page said, unchecked. */
  readonly onMessage: (raw: unknown) => void
  /** The page cannot run here; `detail` is for the log. */
  readonly onBroken: (detail: string) => void
  /** Behind the page until it paints. */
  readonly background: string
  readonly testID?: string
}
