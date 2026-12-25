/**
 * The part of PDF.js the page uses, typed here because the library is only needed to REBUILD the page
 * (`npm run build:pdf-page`): the built `assets/pdf/pdf-page.html` is committed. The build fills these modules in.
 */
declare module 'virtual:pdfjs' {
  export interface PdfViewport {
    readonly width: number
    readonly height: number
    convertToViewportPoint(x: number, y: number): readonly number[]
  }
  export interface PdfRenderTask {
    readonly promise: Promise<void>
    cancel(): void
  }
  export interface PdfPageProxy {
    getViewport(options: { readonly scale: number }): PdfViewport
    render(options: { readonly canvas: HTMLCanvasElement; readonly viewport: PdfViewport }): PdfRenderTask
    getTextContent(): Promise<{ readonly items: readonly object[] }>
    getAnnotations(options: { readonly intent: 'display' }): Promise<readonly object[]>
    cleanup(): boolean
  }
  export interface PdfDocumentProxy {
    readonly numPages: number
    getPage(number: number): Promise<PdfPageProxy>
  }
  export interface PdfLoadingTask {
    readonly promise: Promise<PdfDocumentProxy>
    onPassword: ((update: (password: string) => void, reason: number) => void) | null
    destroy(): Promise<void>
  }
  export interface PdfDocumentOptions {
    readonly data: Uint8Array
    readonly worker: PDFWorker
    readonly wasmUrl: string
    readonly standardFontDataUrl: string
    readonly useWorkerFetch: false
    readonly BinaryDataFactory: new () => { fetch(request: { readonly filename: string }): Promise<Uint8Array> }
    readonly maxImageSize: number
    readonly canvasMaxAreaInBytes: number
    readonly enableXfa: false
    readonly disableWorkerRendering: true
    readonly verbosity: number
  }
  export class PDFWorker {
    constructor(options: { readonly port: Worker })
    readonly promise: Promise<void>
    destroy(): void
  }
  export function getDocument(options: PdfDocumentOptions): PdfLoadingTask
}

/** The worker of PDF.js as the text of one classic script. */
declare module 'virtual:pdfjs-worker' {
  const source: string
  export default source
}

/** The decoders and the two symbol fonts the worker asks for by name, as base64. */
declare module 'virtual:pdfjs-data' {
  const files: Readonly<Record<string, string>>
  export default files
}
