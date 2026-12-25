/**
 * The page that draws a PDF (planning#1577), in a WebView on the phone and in a sandboxed frame on the web. It gets the
 * file from the app, holds it in memory and nowhere else, and is gone when the view closes. It has no address to talk to.
 */
import { safePageSize } from '../../shared/pdf/pdf-layout.js'
import { PDF_LIMITS } from '../../shared/pdf/pdf-limits.js'
import type { PdfHostMessage, PdfPageColors, PdfPageTexts } from '../../shared/pdf/pdf-messages.js'
import { DocumentView } from './document-view.js'
import { listenForPinch } from './gestures.js'
import { bytesFromBase64, openHostPort } from './host-port.js'
import { openDocument, PdfOpenError } from './open-document.js'

const port = openHostPort()
const scroller = document.getElementById('scroll')
const holder = document.getElementById('pages')

let view: DocumentView | null = null
let texts: PdfPageTexts | null = null
let links = false
let incoming: { readonly bytes: Uint8Array; filled: number } | null = null
let opening = false

function look(colors: PdfPageColors, words: PdfPageTexts): void {
  const { style } = document.documentElement
  style.setProperty('--surround', colors.surround)
  style.setProperty('--paper', colors.paper)
  style.setProperty('--shadow', colors.shadow)
  style.setProperty('--note', colors.note)
  texts = words
  scroller?.setAttribute('aria-label', words.document)
  view?.setTexts(words)
}

async function open(data: Uint8Array): Promise<void> {
  if (opening || texts === null || scroller === null || holder === null) return
  opening = true
  try {
    const document = await openDocument(data)
    const first = await document.getPage(1).catch(() => {
      throw new PdfOpenError('damaged')
    })
    const { width, height } = first.getViewport({ scale: 1 })
    port.post({ t: 'opened', pages: document.numPages })
    view = new DocumentView({ document, firstSize: safePageSize({ width, height }), scroller, holder, texts, links, post: port.post })
  } catch (error) {
    port.post({ t: 'failed', why: error instanceof PdfOpenError ? error.why : 'failed' })
  }
}

function receive(message: PdfHostMessage): void {
  switch (message.t) {
    case 'init':
      links = message.links
      look(message.colors, message.texts)
      return
    case 'look':
      look(message.colors, message.texts)
      return
    case 'file':
      if (message.size <= PDF_LIMITS.maxFileBytes) incoming = { bytes: new Uint8Array(message.size), filled: 0 }
      return
    case 'part': {
      if (incoming === null || message.at !== incoming.filled) return
      const part = bytesFromBase64(message.b64)
      incoming.bytes.set(part, incoming.filled)
      incoming.filled += part.length
      port.post({ t: 'got', bytes: incoming.filled })
      if (incoming.filled < incoming.bytes.length) return
      const { bytes } = incoming
      incoming = null
      void open(bytes)
      return
    }
    case 'zoom':
      view?.step(message.step)
  }
}

if (scroller !== null) listenForPinch(scroller, () => view)
port.listen(receive, (bytes) => void open(new Uint8Array(bytes)))
port.post({ t: 'hello' })
