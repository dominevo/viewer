/**
 * pdf-handover — gives the file to the page: in one move on the web, in parts on a phone (its bridge carries text only),
 * each part after the page took the one before, so that one part at a time is in flight.
 */
import { PDF_LIMITS } from '../../../shared/pdf/pdf-limits.js'
import type { PdfHostMessage } from '../../../shared/pdf/pdf-messages.js'
import { bytesToBase64 } from '../../lib/bytes-to-base64.js'

/** How the app reaches the page it drew. */
export interface PdfPagePort {
  readonly send: (message: PdfHostMessage) => void
  /** Hands the bytes over whole; absent where the page can only be sent text. */
  readonly sendBytes?: (bytes: Uint8Array) => void
}

export interface PdfHandover {
  /** The page has taken this many bytes. */
  readonly taken: (bytes: number) => void
}

const NOTHING_LEFT: PdfHandover = { taken: () => undefined }

export function handOver(port: PdfPagePort, bytes: Uint8Array): PdfHandover {
  if (port.sendBytes !== undefined) {
    port.sendBytes(bytes)
    return NOTHING_LEFT
  }
  let sent = 0
  const next = (): void => {
    const end = Math.min(sent + PDF_LIMITS.chunkBytes, bytes.length)
    const part = bytes.subarray(sent, end)
    const at = sent
    sent = end
    port.send({ t: 'part', at, b64: bytesToBase64(part) })
  }
  port.send({ t: 'file', size: bytes.length })
  next()
  return {
    taken: (count) => {
      if (count === sent && sent < bytes.length) next()
    },
  }
}
