/**
 * pdf-source — the bytes of a PDF, read into memory and never into a file. The size is checked before the body is read when
 * the hub says it, and again while it arrives: a file over the limit is given up at the limit, not at its end.
 */
import { fetch } from 'expo/fetch'
import { PDF_LIMITS } from '../../../shared/pdf/pdf-limits.js'

/** Where the file is: an address (absolute, or a path on the connected hub), or its bytes. */
export type PdfSource = { readonly url: string } | { readonly bytes: Uint8Array }

export type PdfReadResult =
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array }
  /** `size` is `null` when nobody said it: the limit was passed on the way. */
  | { readonly kind: 'tooLarge'; readonly size: number | null }
  /** `reason` is the hub's own word (`not-found`, `denied`, …) when it gave one. */
  | { readonly kind: 'refused'; readonly status: number | null; readonly reason: string | null }

export interface PdfReadRequest {
  readonly url: string
  readonly headers: Record<string, string> | undefined
  readonly maxBytes: number
  readonly signal: AbortSignal
}

/** A caller may ask for less than the kit's limit, never for more. */
export function pdfByteLimit(asked: number | undefined): number {
  return asked !== undefined && asked > 0 ? Math.min(asked, PDF_LIMITS.maxFileBytes) : PDF_LIMITS.maxFileBytes
}

function declaredSize(headers: Headers): number | null {
  const text = headers.get('content-length')
  // A compressed answer says the size of what travels, not of the file.
  if (text === null || (headers.get('content-encoding') ?? 'identity') !== 'identity') return null
  const size = Number(text)
  return Number.isSafeInteger(size) && size >= 0 ? size : null
}

async function refusalReason(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    const reason: unknown = typeof body === 'object' && body !== null ? Reflect.get(body, 'reason') : null
    return typeof reason === 'string' && /^[a-z-]{1,40}$/.test(reason) ? reason : null
  } catch {
    return null
  }
}

function join(parts: readonly Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

async function readBody(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array | null> {
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return join(parts, size)
    size += value.length
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    parts.push(value)
  }
}

/** Rejects only when `signal` ends it. A redirect is refused: the credential goes to the address given and to no other. */
export async function readPdf({ url, headers, maxBytes, signal }: PdfReadRequest): Promise<PdfReadResult> {
  const stop = new AbortController()
  const onAbort = (): void => stop.abort()
  signal.addEventListener('abort', onAbort)
  try {
    const response = await fetch(url, { headers: headers ?? {}, redirect: 'error', signal: stop.signal })
    if (!response.ok) return { kind: 'refused', status: response.status, reason: await refusalReason(response) }
    const size = declaredSize(response.headers)
    if (size !== null && size > maxBytes) {
      stop.abort()
      return { kind: 'tooLarge', size }
    }
    const bytes = response.body === null ? new Uint8Array(await response.arrayBuffer()) : await readBody(response.body, maxBytes)
    if (bytes === null || bytes.length > maxBytes) return { kind: 'tooLarge', size }
    return { kind: 'bytes', bytes }
  } catch (error) {
    if (signal.aborted) throw error
    return { kind: 'refused', status: null, reason: null }
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}
