/**
 * @vitest-environment jsdom
 *
 * `shareTemporary` (host API 31, planning#1577): the copy made for the share panel is deleted when the panel closes,
 * after a cancel and after a failure too, and at the next start when the app was killed. In a browser it never
 * turns into a download, and `canShare` says beforehand whether there is a panel at all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Progress {
  readonly totalBytesWritten: number
  readonly totalBytesExpectedToWrite: number
}

const ctl = vi.hoisted(() => ({
  os: 'ios' as 'web' | 'ios' | 'android',
  /** Files on the phone, by uri. */
  files: new Set<string>(),
  /** What was on the phone while the panel was up. */
  duringPanel: [] as string[],
  panel: null as null | (() => Promise<void>),
  panelOptions: [] as (Record<string, unknown> | undefined)[],
  available: true,
  status: 200,
  progress: [] as Progress[],
  /** The download never answers until it is cancelled. */
  hangs: false,
  cancelled: 0,
  downloads: 0,
  deleteFails: false,
  warnings: [] as string[],
  /** What making the folder waits for. */
  mkdir: null as null | Promise<void>,
}))

vi.mock('react-native', () => ({ Platform: { get OS() { return ctl.os } } }))
vi.mock('../../lib/logger.js', () => ({ log: { warn: (_s: string, m: string) => void ctl.warnings.push(m), info: () => undefined, debug: () => undefined, error: () => undefined } }))
vi.mock('expo-sharing', () => ({
  isAvailableAsync: async () => ctl.available,
  shareAsync: async (uri: string, options?: Record<string, unknown>) => {
    ctl.duringPanel = [...ctl.files]
    ctl.panelOptions.push(options)
    expect(ctl.files.has(uri)).toBe(true)
    await ctl.panel?.()
  },
}))
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  FileSystemSessionType: { FOREGROUND: 1 },
  makeDirectoryAsync: async () => void (await ctl.mkdir),
  deleteAsync: async (uri: string) => {
    if (ctl.deleteFails) throw new Error('busy')
    for (const file of [...ctl.files]) if (file.startsWith(uri)) ctl.files.delete(file)
  },
  createDownloadResumable: (_url: string, target: string, options: { headers: Record<string, string>; sessionType: number }, onData: (p: Progress) => void) => ({
    downloadAsync: async () => {
      ctl.downloads += 1
      expect(options.sessionType).toBe(1)
      ctl.files.add(target)
      ctl.progress.forEach(onData)
      if (ctl.hangs) return new Promise(() => undefined)
      return { uri: target, status: ctl.status }
    },
    cancelAsync: async () => void (ctl.cancelled += 1),
  }),
}))

import { safeFileName } from '../kit-share-file.js'
import { canShareFile, shareTemporaryCopy, sweepTemporaryShares, type TemporaryShareTarget } from '../kit-share-temporary.js'

const TARGET: TemporaryShareTarget = { url: 'https://hub/f?path=app.conf', headers: { Authorization: 'Bearer t' }, fileName: 'app.conf', mime: 'text/plain' }

beforeEach(() => {
  ctl.os = 'ios'
  ctl.files.clear()
  ctl.duringPanel = []
  ctl.panel = null
  ctl.panelOptions = []
  ctl.available = true
  ctl.status = 200
  ctl.progress = []
  ctl.hangs = false
  ctl.cancelled = 0
  ctl.downloads = 0
  ctl.deleteFails = false
  ctl.warnings = []
  ctl.mkdir = null
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'canShare')
})

describe('on a phone', () => {
  it('the copy is there while the panel is up and gone when it closes', async () => {
    expect(await shareTemporaryCopy(TARGET)).toBe('shared')
    expect(ctl.duringPanel).toHaveLength(1)
    expect(ctl.duringPanel[0]).toMatch(/\/app\.conf$/)
    expect([...ctl.files]).toEqual([])
  })

  it('is gone when the panel fails, when the hub refuses and when there is no panel', async () => {
    ctl.panel = async () => Promise.reject(new Error('no activity'))
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
    expect([...ctl.files]).toEqual([])
    ctl.panel = null
    ctl.status = 403
    ctl.duringPanel = []
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
    expect(ctl.duringPanel).toEqual([])
    expect([...ctl.files]).toEqual([])
    ctl.available = false
    expect(await shareTemporaryCopy(TARGET)).toBe('unavailable')
    expect([...ctl.files]).toEqual([])
  })

  it('a cancel while the copy arrives stops it, opens no panel and leaves nothing', async () => {
    ctl.hangs = true
    const abort = new AbortController()
    const running = shareTemporaryCopy(TARGET, { signal: abort.signal })
    await vi.waitFor(() => expect(ctl.files.size).toBe(1))
    abort.abort()
    expect(await running).toBe('cancelled')
    expect(ctl.cancelled).toBe(1)
    expect(ctl.duringPanel).toEqual([])
    expect([...ctl.files]).toEqual([])
  })

  it('a cancel while the folder is being made starts no download', async () => {
    let made = (): void => undefined
    ctl.mkdir = new Promise((resolve) => (made = resolve))
    const abort = new AbortController()
    const running = shareTemporaryCopy(TARGET, { signal: abort.signal })
    await new Promise((resolve) => setTimeout(resolve, 0))
    abort.abort()
    made()
    expect(await running).toBe('cancelled')
    expect(ctl.downloads).toBe(0)
    expect(ctl.duringPanel).toEqual([])
  })

  it.each(['%2E%2E%2F%2E%2E%2Fdatabases%2Fstate', 'a#b.txt', '100%.txt', 'what?.txt', 'été 写.pdf'])('the copy of %s stays in its own folder, under its own name', async (name) => {
    const fileName = safeFileName(name)
    await shareTemporaryCopy({ ...TARGET, fileName })
    // What the native side makes of the address: it is parsed as a URI, and its path decoded once.
    const address = new URL(ctl.duringPanel[0] ?? '')
    expect([address.search, address.hash]).toEqual(['', ''])
    const segments = address.pathname.split('/').map(decodeURIComponent)
    expect(segments.slice(0, 3)).toEqual(['', 'cache', 'kit-share-temporary'])
    expect(segments).toHaveLength(5)
    expect(segments[4]).toBe(fileName)
  })

  it('one share never deletes the copy of another', async () => {
    let close = (): void => undefined
    ctl.panel = () => new Promise<void>((resolve) => (close = resolve))
    const first = shareTemporaryCopy(TARGET)
    await vi.waitFor(() => expect(ctl.panelOptions).toHaveLength(1))
    ctl.status = 404
    expect(await shareTemporaryCopy({ ...TARGET, fileName: 'other.txt' })).toBe('failed')
    expect([...ctl.files].map((f) => f.split('/').pop())).toEqual(['app.conf'])
    close()
    expect(await first).toBe('shared')
    expect([...ctl.files]).toEqual([])
  })

  it('reports how much has arrived; a size the hub did not give is null', async () => {
    ctl.progress = [{ totalBytesWritten: 5, totalBytesExpectedToWrite: 10 }, { totalBytesWritten: 9, totalBytesExpectedToWrite: -1 }]
    const seen: unknown[] = []
    await shareTemporaryCopy(TARGET, { onProgress: (p) => seen.push(p) })
    expect(seen).toEqual([{ receivedBytes: 5, totalBytes: 10 }, { receivedBytes: 9, totalBytes: null }])
  })

  it('iOS gets no type: a declared one makes the module keep a second, renamed copy. Android needs it', async () => {
    vi.useFakeTimers()
    await shareTemporaryCopy(TARGET)
    ctl.os = 'android'
    await shareTemporaryCopy(TARGET)
    await vi.runAllTimersAsync()
    expect(ctl.panelOptions).toEqual([undefined, { mimeType: 'text/plain' }])
  })

  it('a copy that cannot be deleted is logged and does not change the answer', async () => {
    ctl.deleteFails = true
    expect(await shareTemporaryCopy(TARGET)).toBe('shared')
    expect(ctl.warnings).toEqual(['temporary copy not deleted'])
  })

  it('the next start clears what a killed app left, and never the copy of a share in progress', async () => {
    ctl.files.add('file:///cache/kit-share-temporary/old/app.conf')
    ctl.files.add('file:///cache/kit-share/rules.json')
    await sweepTemporaryShares()
    expect([...ctl.files]).toEqual(['file:///cache/kit-share/rules.json'])
    ctl.files.clear()
    let close = (): void => undefined
    ctl.panel = () => new Promise<void>((resolve) => (close = resolve))
    const running = shareTemporaryCopy(TARGET)
    await vi.waitFor(() => expect(ctl.panelOptions).toHaveLength(1))
    await sweepTemporaryShares()
    expect(ctl.files.size).toBe(1)
    close()
    await running
  })

  it('Android: the answer comes at once, the copy goes a minute later, and the sweep leaves it alone until then', async () => {
    vi.useFakeTimers()
    ctl.os = 'android'
    expect(await shareTemporaryCopy(TARGET)).toBe('shared')
    await vi.advanceTimersByTimeAsync(59_000)
    await sweepTemporaryShares()
    expect(ctl.files.size).toBe(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(ctl.files.size).toBe(0)
    ctl.files.add('file:///cache/kit-share-temporary/old/app.conf')
    await sweepTemporaryShares()
    expect(ctl.files.size).toBe(0)
  })

  it('Android: a copy no app was given is deleted at once', async () => {
    ctl.os = 'android'
    ctl.status = 403
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
    expect(ctl.files.size).toBe(0)
  })

  it('Android: a panel that never opened leaves no copy waiting', async () => {
    ctl.os = 'android'
    ctl.panel = async () => Promise.reject(new Error('no activity'))
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
    expect(ctl.files.size).toBe(0)
  })

  it('Android: the copy stays for as long as the panel is open, and its minute starts at the answer', async () => {
    vi.useFakeTimers()
    ctl.os = 'android'
    let close = (): void => undefined
    ctl.panel = () => new Promise<void>((resolve) => (close = resolve))
    const running = shareTemporaryCopy(TARGET)
    await vi.advanceTimersByTimeAsync(600_000)
    await sweepTemporaryShares()
    expect(ctl.files.size).toBe(1)
    close()
    expect(await running).toBe('shared')
    await vi.advanceTimersByTimeAsync(59_000)
    expect(ctl.files.size).toBe(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(ctl.files.size).toBe(0)
  })

  it('can always share', () => expect(canShareFile()).toBe(true))
})

describe('in a browser', () => {
  const setNavigator = (share: ((data: ShareData) => Promise<void>) | undefined, canShare?: (data: ShareData) => boolean): void => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare })
  }
  const answer = (): Response => new Response('port = 80', { status: 200, headers: { 'content-length': '9' } })

  beforeEach(() => {
    ctl.os = 'web'
    vi.stubGlobal('fetch', vi.fn(async () => answer()))
  })

  it('says no where files cannot be shared, and asks about THIS kind of file', () => {
    setNavigator(undefined)
    expect(canShareFile()).toBe(false)
    setNavigator(async () => undefined, (data) => data.files?.[0]?.type === 'text/plain')
    expect(canShareFile()).toBe(true)
    expect(canShareFile({ fileName: 'a.conf', mimeType: 'text/plain' })).toBe(true)
    expect(canShareFile({ fileName: 'a.iso', mimeType: 'application/octet-stream' })).toBe(false)
  })

  it('with no panel it is unavailable: nothing is fetched and nothing is downloaded', async () => {
    setNavigator(undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
    expect(await shareTemporaryCopy(TARGET)).toBe('unavailable')
    expect(fetch).not.toHaveBeenCalled()
    expect(click).not.toHaveBeenCalled()
  })

  it('fetches with the credential and hands the file to the panel, with progress', async () => {
    const shared: File[] = []
    setNavigator(async (data) => void shared.push(...(data.files ?? [])), () => true)
    const seen: unknown[] = []
    expect(await shareTemporaryCopy(TARGET, { onProgress: (p) => seen.push(p) })).toBe('shared')
    expect(vi.mocked(fetch).mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: 'Bearer t' }, cache: 'no-store' })
    expect(shared.map((f) => [f.name, f.type, f.size])).toEqual([['app.conf', 'text/plain', 9]])
    expect(seen.at(-1)).toEqual({ receivedBytes: 9, totalBytes: 9 })
  })

  it('tells the person closing the panel from the browser refusing to open it', async () => {
    setNavigator(async () => Promise.reject(new DOMException('closed', 'AbortError')), () => true)
    expect(await shareTemporaryCopy(TARGET)).toBe('cancelled')
    setNavigator(async () => Promise.reject(new DOMException('no gesture', 'NotAllowedError')), () => true)
    expect(await shareTemporaryCopy(TARGET)).toBe('needs-tap')
    setNavigator(async () => Promise.reject(new Error('x')), () => true)
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
  })

  describe('after needs-tap', () => {
    const noGesture = async (): Promise<void> => Promise.reject(new DOMException('no gesture', 'NotAllowedError'))

    beforeEach(async () => {
      vi.useFakeTimers()
      setNavigator(noGesture, () => true)
      expect(await shareTemporaryCopy(TARGET)).toBe('needs-tap')
      expect(fetch).toHaveBeenCalledTimes(1)
    })
    afterEach(() => vi.runAllTimersAsync())

    it('the next call shares the bytes that already came, and then lets go of them', async () => {
      const shared: File[] = []
      setNavigator(async (data) => void shared.push(...(data.files ?? [])), () => true)
      expect(await shareTemporaryCopy(TARGET)).toBe('shared')
      expect(shared.map((f) => [f.name, f.size])).toEqual([['app.conf', 9]])
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(await shareTemporaryCopy(TARGET)).toBe('shared')
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('a second refusal keeps them for one more tap', async () => {
      expect(await shareTemporaryCopy(TARGET)).toBe('needs-tap')
      setNavigator(async () => undefined, () => true)
      expect(await shareTemporaryCopy(TARGET)).toBe('shared')
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['another address', { url: 'https://hub/f?path=other.conf' }],
      ['another name', { fileName: 'other.conf' }],
      ['another credential', { headers: { Authorization: 'Bearer other' } }],
    ])('%s is fetched, and the kept bytes are dropped', async (_what, change) => {
      setNavigator(async () => undefined, () => true)
      expect(await shareTemporaryCopy({ ...TARGET, ...change })).toBe('shared')
      expect(await shareTemporaryCopy(TARGET)).toBe('shared')
      expect(fetch).toHaveBeenCalledTimes(3)
    })

    it('they are dropped after two minutes', async () => {
      await vi.advanceTimersByTimeAsync(120_000)
      setNavigator(async () => undefined, () => true)
      expect(await shareTemporaryCopy(TARGET)).toBe('shared')
      expect(fetch).toHaveBeenCalledTimes(2)
    })
  })

  it('a refusal of the hub is failed, a cancel is cancelled', async () => {
    setNavigator(async () => undefined, () => true)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })))
    expect(await shareTemporaryCopy(TARGET)).toBe('failed')
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))))
    const abort = new AbortController()
    const running = shareTemporaryCopy(TARGET, { signal: abort.signal })
    abort.abort()
    expect(await running).toBe('cancelled')
  })
})
