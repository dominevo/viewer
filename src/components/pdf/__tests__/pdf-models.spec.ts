import { afterEach, describe, expect, it, vi } from 'vitest'
import { PDF_LIMITS } from '../../../../shared/pdf/pdf-limits.js'
import type { PdfHostMessage } from '../../../../shared/pdf/pdf-messages.js'
import { emitAppState, setTestAppState } from '../../../testing/app-state-control.js'
import { handOver } from '../pdf-handover.js'
import { isLockedPageAddress, LOCKED_FRAME_SANDBOX } from '../../locked-page/locked-page-security.js'
import { pdfByteLimit, readPdf } from '../pdf-source.js'
import { mayRetry, nextPdfState, PDF_LOADING } from '../pdf-view-model.js'
import { webAssetUri } from '../../locked-page/web-asset-uri.js'

const MB = 1024 * 1024
const read = (over: Partial<Parameters<typeof readPdf>[0]> = {}) =>
  readPdf({ url: 'https://hub.test/f.pdf', headers: { Authorization: 'Bearer x' }, maxBytes: 10, signal: new AbortController().signal, ...over })

/** A body that counts what was taken from it. */
function slowBody(parts: number, size: number): { readonly body: ReadableStream<Uint8Array>; readonly taken: () => number; readonly cancelled: () => boolean } {
  let taken = 0
  let cancelled = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        if (taken === parts) c.close()
        else {
          taken += 1
          c.enqueue(new Uint8Array(size).fill(taken))
        }
      },
      cancel() {
        cancelled = true
      },
    },
    { highWaterMark: 0 },
  )
  return { body, taken: () => taken, cancelled: () => cancelled }
}

afterEach(() => {
  setTestAppState('active')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('reading the file', () => {
  it('returns the bytes in order, sends the credential and refuses a redirect', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(slowBody(3, 3).body))
    vi.stubGlobal('fetch', fetch)
    expect(await read()).toEqual({ kind: 'bytes', bytes: new Uint8Array([1, 1, 1, 2, 2, 2, 3, 3, 3]) })
    expect(fetch).toHaveBeenCalledWith('https://hub.test/f.pdf', expect.objectContaining({ redirect: 'error', headers: { Authorization: 'Bearer x' } }))
  })

  it('does not read a body announced over the limit', async () => {
    const { body, taken } = slowBody(100, 5)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { headers: { 'content-length': '500' } })))
    expect(await read()).toEqual({ kind: 'tooLarge', size: 500 })
    expect(taken()).toBe(0)
  })

  it('gives up at the limit when the size was not announced', async () => {
    const { body, taken, cancelled } = slowBody(100, 5)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)))
    expect(await read()).toEqual({ kind: 'tooLarge', size: null })
    expect(taken()).toBe(3)
    expect(cancelled()).toBe(true)
  })

  it("hands over the hub's word for a refusal, and nothing that is not a word", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"kind":"refused","reason":"denied"}', { status: 403 })))
    expect(await read()).toEqual({ kind: 'refused', status: 403, reason: 'denied' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"reason":"<b>Hi there</b>"}', { status: 502 })))
    expect(await read()).toEqual({ kind: 'refused', status: 502, reason: null })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect(await read()).toEqual({ kind: 'refused', status: null, reason: null })
  })

  it('rejects, and says nothing else, when the view closed', async () => {
    const stop = new AbortController()
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      stop.abort()
      if (init.signal?.aborted === true) throw new Error('aborted')
      return new Response('late')
    }))
    await expect(read({ signal: stop.signal })).rejects.toThrow('aborted')
  })

  it('gives up on a hub that goes quiet, before the answer or in the middle of the file', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => undefined)))
    const never = read()
    await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs)
    expect(await never).toEqual({ kind: 'refused', status: null, reason: null })

    let feed: ReadableStreamDefaultController<Uint8Array> | null = null
    const body = new ReadableStream<Uint8Array>({ start: (c) => { feed = c } })
    const stall = vi.fn().mockResolvedValue(new Response(body))
    vi.stubGlobal('fetch', stall)
    const done = vi.fn()
    const slow = read({ maxBytes: 100 }).then(done)
    // Slow is fine for as long as something comes: this takes three times the limit.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs * 0.75)
      Reflect.apply(Reflect.get(feed ?? {}, 'enqueue'), feed, [new Uint8Array(1)])
    }
    await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await slow
    expect(done).toHaveBeenCalledWith({ kind: 'refused', status: null, reason: null })
    expect(stall.mock.calls[0]?.[1].signal.aborted).toBe(true)
  })

  it('does not count the time the app was away as a silence of the hub', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => undefined)))
    const done = vi.fn()
    const reading = read().then(done)
    await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs - 1)
    emitAppState('background')
    await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs * 3)
    emitAppState('active')
    await vi.advanceTimersByTimeAsync(PDF_LIMITS.downloadIdleMs - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await reading
    expect(done).toHaveBeenCalledWith({ kind: 'refused', status: null, reason: null })
  })

  it('lets a caller lower the limit, never raise it', () => {
    expect(pdfByteLimit(undefined)).toBe(25 * MB)
    expect(pdfByteLimit(5 * MB)).toBe(5 * MB)
    expect(pdfByteLimit(500 * MB)).toBe(25 * MB)
  })
})

describe('handing the file to the page', () => {
  it('sends parts one at a time, each after the page took the last', () => {
    const sent: PdfHostMessage[] = []
    const bytes = new Uint8Array(PDF_LIMITS.chunkBytes * 2 + 5).map((_, i) => i % 251)
    const { taken } = handOver({ send: (m) => sent.push(m) }, bytes)
    expect(sent.map((m) => m.t)).toEqual(['file', 'part'])
    taken(7)
    expect(sent).toHaveLength(2)
    taken(PDF_LIMITS.chunkBytes)
    taken(PDF_LIMITS.chunkBytes)
    expect(sent).toHaveLength(3)
    taken(PDF_LIMITS.chunkBytes * 2)
    taken(bytes.length)
    expect(sent).toHaveLength(4)
    const parts = sent.flatMap((m) => (m.t === 'part' ? [Buffer.from(m.b64, 'base64')] : []))
    expect(Buffer.concat(parts).equals(Buffer.from(bytes))).toBe(true)
  })

  it('moves the bytes whole where the page can take them', () => {
    const sendBytes = vi.fn()
    const send = vi.fn()
    handOver({ send, sendBytes }, new Uint8Array(3))
    expect(sendBytes).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('states', () => {
  const open = nextPdfState(PDF_LOADING, { t: 'opened', pages: 4 })

  it('opens, follows the page and starts again', () => {
    expect(open).toEqual({ kind: 'open', pages: 4, page: 1, canZoomIn: true, canZoomOut: true })
    expect(nextPdfState(open, { t: 'view', page: 9, canZoomIn: false, canZoomOut: true })).toMatchObject({ page: 4, canZoomIn: false })
    expect(nextPdfState(open, { t: 'start' })).toEqual(PDF_LOADING)
  })

  it('does not go back on a failure, or fail a document that opened, on the word of the page', () => {
    const failed = nextPdfState(PDF_LOADING, { t: 'failed', why: 'password' })
    expect(failed).toEqual({ kind: 'failed', failure: { why: 'password' } })
    expect(nextPdfState(failed, { t: 'opened', pages: 3 })).toBe(failed)
    expect(nextPdfState(open, { t: 'failed', why: 'damaged' })).toBe(open)
  })

  it('offers another try only where it can help', () => {
    expect(mayRetry({ why: 'unreachable', status: 503, reason: null })).toBe(true)
    expect(mayRetry({ why: 'failed' })).toBe(true)
    expect(mayRetry({ why: 'damaged' })).toBe(false)
    expect(mayRetry({ why: 'tooLarge', size: 1, limit: 1 })).toBe(false)
  })
})

describe('where the page may be', () => {
  const page = 'file:///app/pdf-page.html'
  it('is its own file and nowhere else', () => {
    expect(isLockedPageAddress(page, page)).toBe(true)
    expect(isLockedPageAddress(`${page}#x`, page)).toBe(true)
    // The same file, as the system may spell it.
    expect(isLockedPageAddress('file:///private/var/a%20b/@x/p.html', 'file:///var/a%20b/%40x/p.html')).toBe(true)
    expect(isLockedPageAddress('file:///var/%', 'file:///var/%')).toBe(true)
    for (const url of ['https://example.com/', 'file:///app/other.html', `${page}?x`, 'about:blank', 'javascript:1']) expect(isLockedPageAddress(url, page)).toBe(false)
  })
  it('is an origin of its own on the web', () => {
    expect(LOCKED_FRAME_SANDBOX.split(' ')).toEqual(['allow-scripts'])
  })
  it('is found by address in either shape a web build gives', () => {
    expect(webAssetUri('/viewer/assets/x.html')).toBe('/viewer/assets/x.html')
    expect(webAssetUri({ uri: '/x.html' })).toBe('/x.html')
    expect(webAssetUri(12)).toBeNull()
  })
})
