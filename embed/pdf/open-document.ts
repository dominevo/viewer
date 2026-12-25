/**
 * open-document — PDF.js, set up for a file nobody vouches for: its scripts are not read (the interpreter is not even in
 * this build), nothing is fetched (what the worker asks for by name is in the page), and one image cannot take the
 * phone's memory. The page's own content policy says the same again: no connection, no frame, no form.
 */
import { getDocument, PDFWorker, type PdfDocumentProxy } from 'virtual:pdfjs'
import workerSource from 'virtual:pdfjs-worker'
import dataFiles from 'virtual:pdfjs-data'

import { PDF_LIMITS } from '../../shared/pdf/pdf-limits.js'
import type { PdfPageFailure } from '../../shared/pdf/pdf-messages.js'
import { bytesFromBase64 } from './host-port.js'

/** A prefix the library wants; the factory below reads the name after it and nothing is ever requested. */
const IN_PAGE = 'in-page/'
const ERRORS_ONLY = 0

class InPageData {
  async fetch({ filename }: { readonly filename: string }): Promise<Uint8Array> {
    const text = Object.hasOwn(dataFiles, filename) ? dataFiles[filename] : undefined
    if (text === undefined) throw new Error(`${filename} is not in this build`)
    return bytesFromBase64(text)
  }
}

export class PdfOpenError extends Error {
  constructor(readonly why: PdfPageFailure) {
    super(why)
  }
}

function startWorker(): PDFWorker {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const port = new Worker(url)
  URL.revokeObjectURL(url)
  return new PDFWorker({ port })
}

export async function openDocument(data: Uint8Array): Promise<PdfDocumentProxy> {
  const worker = startWorker()
  const task = getDocument({
    data,
    worker,
    wasmUrl: IN_PAGE,
    standardFontDataUrl: IN_PAGE,
    useWorkerFetch: false,
    BinaryDataFactory: InPageData,
    maxImageSize: PDF_LIMITS.maxImagePixels,
    canvasMaxAreaInBytes: PDF_LIMITS.maxPagePixels * 4,
    enableXfa: false,
    disableWorkerRendering: true,
    verbosity: ERRORS_ONLY,
  })
  const locked = new Promise<never>((_resolve, reject) => {
    task.onPassword = () => reject(new PdfOpenError('password'))
  })
  try {
    const document = await Promise.race([task.promise, locked])
    if (document.numPages < 1) throw new PdfOpenError('damaged')
    if (document.numPages > PDF_LIMITS.maxPages) throw new PdfOpenError('tooManyPages')
    return document
  } catch (error) {
    void task.destroy()
    if (error instanceof PdfOpenError) throw error
    throw new PdfOpenError(error instanceof Error && error.name === 'PasswordException' ? 'password' : 'damaged')
  }
}
