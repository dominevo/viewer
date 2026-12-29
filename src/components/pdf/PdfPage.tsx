/** PdfPage — the bundled page that draws a PDF. */
import React from 'react'

import pdfPageAsset from '../../../assets/pdf/pdf-page.html'
import { LockedPage } from '../locked-page/LockedPage.js'
import type { PdfPageProps } from './pdf-page-props.js'

export function PdfPage(props: PdfPageProps): React.JSX.Element | null {
  // i18n-ok: the name of the format, the same in every language
  return <LockedPage asset={pdfPageAsset} title="PDF" {...props} />
}
