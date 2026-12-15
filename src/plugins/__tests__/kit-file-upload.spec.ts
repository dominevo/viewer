/**
 * @vitest-environment jsdom
 *
 * `useKitFileUpload`: pick, then stream. Native hands the file's uri to the upload task (a binary body,
 * no base64 read); web streams the `File` through XHR. Failures are results, never throws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface UploadCall { url: string; uri: string; options: Record<string, unknown> }
const ctl = vi.hoisted(() => ({
  os: 'ios' as 'web' | 'ios',
  picked: { canceled: false, assets: [] as { name: string; size?: number; mimeType?: string; uri: string }[] },
  pickArgs: [] as unknown[],
  pickThrows: false,
  uploads: [] as UploadCall[],
  answer: { status: 201, body: '{"ok":true}' } as { status: number; body: string } | null,
  progress: [] as { totalBytesSent: number; totalBytesExpectedToSend: number }[],
  cancelled: 0,
  rejectOnCancel: false,
  rejectUpload: null as (() => void) | null,
  created: 0,
  deleted: [] as string[],
  reads: 0,
}))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('expo-document-picker', () => ({
  getDocumentAsync: async (args: unknown) => {
    ctl.pickArgs.push(args)
    if (ctl.pickThrows) throw new Error('picker gone')
    return ctl.picked
  },
}))
vi.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  readAsStringAsync: async () => { ctl.reads += 1; return '' },
  deleteAsync: async (uri: string) => void ctl.deleted.push(uri),
  createUploadTask: (url: string, uri: string, options: Record<string, unknown>, cb: (p: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void) => {
    ctl.created += 1
    return {
      uploadAsync: () => {
        ctl.uploads.push({ url, uri, options })
        for (const p of ctl.progress) cb(p)
        if (!ctl.rejectOnCancel) return Promise.resolve(ctl.answer)
        // Mid-flight: stays pending until cancelAsync, then REJECTS like the native task does.
        return new Promise((_resolve, reject) => { ctl.rejectUpload = () => reject(new Error('cancelled by task')) })
      },
      cancelAsync: async () => {
        ctl.cancelled += 1
        ctl.rejectUpload?.()
      },
    }
  },
}))

import { PICK_MIME_TYPES, pickKitFiles, releaseKitFile, resetKitFileHandles, uploadKitFile, adoptWebFiles } from '../kit-file-upload.js'

beforeEach(() => {
  ctl.os = 'ios'
  ctl.picked = { canceled: false, assets: [{ name: 'a.pdf', size: 12, mimeType: 'application/pdf', uri: 'file:///cache/a.pdf' }] }
  ctl.pickArgs = []
  ctl.pickThrows = false
  ctl.uploads = []
  ctl.answer = { status: 201, body: '{"ok":true}' }
  ctl.progress = []
  ctl.cancelled = 0
  ctl.rejectOnCancel = false
  ctl.rejectUpload = null
  ctl.created = 0
  ctl.deleted = []
  ctl.reads = 0
  resetKitFileHandles()
})
afterEach(() => vi.unstubAllGlobals())

describe('pickKitFiles on the phone', () => {
  it('asks the picker for the kind, copies to cache, and returns descriptors with a handle that is not the uri', async () => {
    const files = await pickKitFiles({ kinds: 'media', multiple: true })
    expect(ctl.pickArgs).toEqual([{ type: PICK_MIME_TYPES.media, multiple: true, copyToCacheDirectory: true }])
    expect(PICK_MIME_TYPES.media).toContain('image/*')
    expect(files).toEqual([{ name: 'a.pdf', size: 12, mimeType: 'application/pdf', handle: expect.any(String) }])
    expect(files[0]?.handle).not.toContain('file://')
  })

  it('a cancelled pick is an empty list; a picker that throws is an empty list too', async () => {
    ctl.picked = { canceled: true, assets: [] }
    expect(await pickKitFiles()).toEqual([])
    ctl.pickThrows = true
    expect(await pickKitFiles()).toEqual([])
  })

  it('reports an unknown size as null', async () => {
    ctl.picked = { canceled: false, assets: [{ name: 'b', uri: 'file:///cache/b' }] }
    expect(await pickKitFiles()).toMatchObject([{ size: null, mimeType: null }])
  })
})

describe('uploadKitFile on the phone', () => {
  it('streams the picked uri with the verb and headers, never reading the file into JS, and reports progress', async () => {
    const [file] = await pickKitFiles()
    ctl.progress = [{ totalBytesSent: 5, totalBytesExpectedToSend: 12 }, { totalBytesSent: 12, totalBytesExpectedToSend: 12 }]
    const seen: { sent: number; total: number }[] = []
    const result = await uploadKitFile(file?.handle ?? '', { url: 'https://hub/up?path=a', headers: { Authorization: 'Bearer t' } }, { onProgress: (p) => seen.push(p) })
    expect(result).toEqual({ ok: true, status: 201, body: '{"ok":true}' })
    expect(ctl.uploads).toEqual([{ url: 'https://hub/up?path=a', uri: 'file:///cache/a.pdf', options: { httpMethod: 'PUT', headers: { Authorization: 'Bearer t' }, uploadType: 0, sessionType: 1 } }])
    expect(seen).toEqual([{ sent: 5, total: 12 }, { sent: 12, total: 12 }])
    expect(ctl.reads).toBe(0)
  })

  it('a refusal keeps its status and body so the app can read the named reason', async () => {
    const [file] = await pickKitFiles()
    ctl.answer = { status: 409, body: '{"reason":"exists"}' }
    expect(await uploadKitFile(file?.handle ?? '', { url: 'u' })).toEqual({ ok: false, failure: 'http', status: 409, body: '{"reason":"exists"}' })
  })

  it('a transfer that throws is a network failure and an unknown handle is named', async () => {
    const [file] = await pickKitFiles()
    ctl.answer = null
    expect(await uploadKitFile(file?.handle ?? '', { url: 'u' })).toMatchObject({ ok: false, failure: 'network' })
    expect(await uploadKitFile('nope', { url: 'u' })).toMatchObject({ ok: false, failure: 'unknown-handle' })
  })

  it('an already-aborted signal creates no task', async () => {
    const [file] = await pickKitFiles()
    const controller = new AbortController()
    controller.abort()
    expect(await uploadKitFile(file?.handle ?? '', { url: 'u' }, { signal: controller.signal })).toMatchObject({ failure: 'cancelled' })
    expect(ctl.created).toBe(0)
  })

  it('an abort mid-flight cancels the task, and the task rejecting after the cancel is cancelled, not network', async () => {
    const [file] = await pickKitFiles()
    ctl.rejectOnCancel = true
    const controller = new AbortController()
    const pending = uploadKitFile(file?.handle ?? '', { url: 'u' }, { signal: controller.signal })
    await Promise.resolve()
    controller.abort()
    expect(await pending).toEqual({ ok: false, failure: 'cancelled', status: null, body: '' })
    expect(ctl.cancelled).toBe(1)
  })

  it('release deletes the cache copy once and the handle stops working', async () => {
    const [file] = await pickKitFiles()
    await releaseKitFile(file?.handle ?? '')
    await releaseKitFile(file?.handle ?? '')
    expect(ctl.deleted).toEqual(['file:///cache/a.pdf'])
    expect(await uploadKitFile(file?.handle ?? '', { url: 'u' })).toMatchObject({ failure: 'unknown-handle' })
  })
})

class FakeXhr {
  static last: FakeXhr | null = null
  upload: { onprogress: ((e: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 0
  responseText = ''
  method = ''
  url = ''
  headers: Record<string, string> = {}
  sent: unknown = null
  constructor() { FakeXhr.last = this }
  open(method: string, url: string) { this.method = method; this.url = url }
  setRequestHeader(k: string, v: string) { this.headers[k] = v }
  send(body: unknown) { this.sent = body }
  abort() { this.onabort?.() }
}

describe('on the web', () => {
  beforeEach(() => {
    ctl.os = 'web'
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
  })

  it('pickFiles opens a hidden input with the kind as accept, and a cancel is an empty list', async () => {
    const created: HTMLInputElement[] = []
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = real(tag)
      if (el instanceof HTMLInputElement) { created.push(el); vi.spyOn(el, 'click').mockImplementation(() => el.dispatchEvent(new Event('cancel'))) }
      return el
    })
    expect(await pickKitFiles({ kinds: 'media', multiple: true })).toEqual([])
    expect(created[0]).toMatchObject({ type: 'file', multiple: true, accept: 'image/*,video/*,audio/*' })
    vi.restoreAllMocks()
  })

  it('pickFiles stays in the document while open, leaves it after, and a window focus with no event resolves []', async () => {
    vi.useFakeTimers()
    const inputs: HTMLInputElement[] = []
    const real = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = real(tag)
      if (el instanceof HTMLInputElement) { inputs.push(el); vi.spyOn(el, 'click').mockImplementation(() => undefined) }
      return el
    })
    const pending = pickKitFiles()
    expect(document.body.contains(inputs[0] ?? null)).toBe(true)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(1500)
    expect(await pending).toEqual([])
    expect(document.body.contains(inputs[0] ?? null)).toBe(false)
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('removes its abort listener once the upload ends', async () => {
    const [picked] = adoptWebFiles([new File(['x'], 'x')])
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')
    const pending = uploadKitFile(picked?.handle ?? '', { url: 'u' }, { signal: controller.signal })
    FakeXhr.last!.status = 200
    FakeXhr.last?.onload?.()
    await pending
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
  })

  it('uploads the File itself (streamed by the browser) with the verb and headers, and maps progress', async () => {
    const file = new File(['hello'], 'h.txt', { type: 'text/plain' })
    const [picked] = adoptWebFiles([file])
    expect(picked).toMatchObject({ name: 'h.txt', size: 5, mimeType: 'text/plain' })
    const seen: { sent: number; total: number }[] = []
    const pending = uploadKitFile(picked?.handle ?? '', { url: 'https://hub/up', method: 'POST', headers: { 'X-A': '1' } }, { onProgress: (p) => seen.push(p) })
    const xhr = FakeXhr.last
    expect(xhr).toMatchObject({ method: 'POST', url: 'https://hub/up', headers: { 'X-A': '1' } })
    expect(xhr?.sent).toBe(file)
    xhr?.upload.onprogress?.({ loaded: 3, total: 5, lengthComputable: true })
    xhr!.status = 200
    xhr!.responseText = 'done'
    xhr?.onload?.()
    expect(await pending).toEqual({ ok: true, status: 200, body: 'done' })
    expect(seen).toEqual([{ sent: 3, total: 5 }])
  })

  it('a 4xx is http, a socket error is network, an abort is cancelled', async () => {
    const [picked] = adoptWebFiles([new File(['x'], 'x')])
    const refused = uploadKitFile(picked?.handle ?? '', { url: 'u' })
    FakeXhr.last!.status = 409
    FakeXhr.last!.responseText = '{"reason":"exists"}'
    FakeXhr.last?.onload?.()
    expect(await refused).toEqual({ ok: false, failure: 'http', status: 409, body: '{"reason":"exists"}' })
    const broken = uploadKitFile(picked?.handle ?? '', { url: 'u' })
    FakeXhr.last?.onerror?.()
    expect(await broken).toMatchObject({ failure: 'network' })
    const controller = new AbortController()
    const aborted = uploadKitFile(picked?.handle ?? '', { url: 'u' }, { signal: controller.signal })
    controller.abort()
    expect(await aborted).toMatchObject({ failure: 'cancelled' })
  })
})
