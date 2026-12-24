/**
 * @vitest-environment jsdom
 *
 * A hub file inside the desktop window (planning#1522): a shell with bridge API 4
 * saves it itself, with the sign-in header, instead of the page opening the
 * address in a browser that has no session. Every answer of the shell is told
 * apart, and nothing that names the file reaches the log.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

import i18n from '../../../app/i18n.js'
import { log } from '../../../lib/logger.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { useMediaDownload, useMediaDownloadOutcome, type MediaDownloadRequest } from '../use-media-download.js'

const notice = vi.hoisted(() => vi.fn())
vi.mock('../../ui/confirm.js', () => ({ useNotice: () => notice }))
// The connected hub: the only origin the sign-in may travel to.
const connected = vi.hoisted((): { serverUrl: string | null } => ({ serverUrl: 'https://hub.test:8443' }))
vi.mock('../../../data/use-thumb-auth.js', () => ({
  useThumbAuth: () => ({ serverUrl: connected.serverUrl, bearer: null }),
}))

const GLOBAL = 'dominevoDesktop'
const URL_ON_HUB = 'https://hub.test:8443/files/clip-7?part=1'
const TOKEN = 'token-abc-123'
const FILE_NAME = 'clip-seven.mp4'

const REQUEST: MediaDownloadRequest = {
  url: URL_ON_HUB,
  fileName: FILE_NAME,
  mime: 'video/mp4',
  headers: { Authorization: `Bearer ${TOKEN}`, 'X-Other': 'dropped' },
}

const base = { prepareHub: () => undefined, openAuthSession: () => undefined, shellVersion: '1.0.0' }

function installShell(bridgeApi: number, answer: () => Promise<unknown>): ReturnType<typeof vi.fn> {
  const downloadHubFile = vi.fn(answer)
  Reflect.set(window, GLOBAL, { ...base, bridgeApi, downloadHubFile })
  return downloadHubFile
}

type OpenSpy = MockInstance<typeof window.open>

function spyOpen(): OpenSpy {
  return vi.spyOn(window, 'open').mockReturnValue(null)
}

function logged(): string {
  return JSON.stringify([
    vi.mocked(log.warn).mock.calls,
    vi.mocked(log.info).mock.calls,
  ])
}

void i18n
beforeEach(() => {
  setTestPlatform('web')
  vi.spyOn(log, 'warn').mockImplementation(() => undefined)
  vi.spyOn(log, 'info').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  notice.mockReset()
  Reflect.deleteProperty(window, GLOBAL)
  setTestPlatform('ios')
  connected.serverUrl = 'https://hub.test:8443'
})

describe('a hub file inside the desktop window', () => {
  it('is saved by an API 4 shell: absolute address, the sign-in header alone, the file name', async () => {
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('delivered')
    expect(downloadHubFile).toHaveBeenCalledTimes(1)
    expect(downloadHubFile).toHaveBeenCalledWith({
      url: URL_ON_HUB,
      headers: { Authorization: `Bearer ${TOKEN}` },
      suggestedName: FILE_NAME,
    })
    expect(open).not.toHaveBeenCalled()
    expect(notice).not.toHaveBeenCalled()
  })

  it('sends no header at all when the caller gave no sign-in', async () => {
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const { result } = renderHook(() => useMediaDownloadOutcome())

    await result.current({ url: URL_ON_HUB, fileName: FILE_NAME, mime: 'video/mp4', headers: { 'X-Other': 'dropped' } })
    expect(downloadHubFile).toHaveBeenCalledWith({ url: URL_ON_HUB, suggestedName: FILE_NAME })
  })

  it('says nothing when the save dialog was closed', async () => {
    installShell(4, async () => ({ status: 'cancelled' }))
    const outcome = renderHook(() => useMediaDownloadOutcome())
    const plain = renderHook(() => useMediaDownload())

    expect(await outcome.result.current(REQUEST)).toBe('cancelled')
    // Nothing is left for the caller to say either: `false` would raise its failure notice.
    expect(await plain.result.current(REQUEST)).toBe(true)
    expect(notice).not.toHaveBeenCalled()
  })

  it('tells the person when the shell refused, and does not leave it to the caller', async () => {
    installShell(4, async () => ({ status: 'refused', reason: 'origin-not-prepared' }))
    const outcome = renderHook(() => useMediaDownloadOutcome())

    expect(await outcome.result.current(REQUEST)).toBe('failed-told')
    expect(notice).toHaveBeenCalledTimes(1)
    expect(notice).toHaveBeenCalledWith({
      title: i18n.t('v2.mediaDownload.title'),
      message: i18n.t('v2.mediaDownload.refused'),
    })
    expect(await renderHook(() => useMediaDownload()).result.current(REQUEST)).toBe(false)
  })

  it('names the answer of the hub when it did not hand the file over', async () => {
    installShell(4, async () => ({ status: 'failed', httpStatus: 401 }))
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('failed-told')
    expect(notice).toHaveBeenCalledWith({
      title: i18n.t('v2.mediaDownload.title'),
      message: i18n.t('v2.mediaDownload.failedStatus', { status: 401 }),
    })
    expect(i18n.t('v2.mediaDownload.failedStatus', { status: 401 })).toContain('401')
  })

  it.each([
    ['no answer from the hub', async (): Promise<unknown> => ({ status: 'failed', httpStatus: null })],
    ['an answer it cannot read', async (): Promise<unknown> => ({ status: 'done' })],
    ['a call that rejects', (): Promise<unknown> => Promise.reject(new Error(`cannot reach ${URL_ON_HUB}`))],
  ])('tells the person on %s', async (_name, answer) => {
    installShell(4, answer)
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('failed-told')
    expect(notice).toHaveBeenCalledWith({
      title: i18n.t('v2.mediaDownload.title'),
      message: i18n.t('v2.mediaDownload.failedNoAnswer'),
    })
  })

  it('never logs the address, the token or the file name', async () => {
    const answers: readonly (() => Promise<unknown>)[] = [
      async () => ({ status: 'saved' }),
      async () => ({ status: 'cancelled' }),
      async () => ({ status: 'refused', reason: 'header-not-allowed' }),
      async () => ({ status: 'failed', httpStatus: 403 }),
      () => Promise.reject(new Error(`${URL_ON_HUB} ${TOKEN} ${FILE_NAME}`)),
    ]
    for (const answer of answers) {
      installShell(4, answer)
      await renderHook(() => useMediaDownloadOutcome()).result.current(REQUEST)
    }
    const text = logged()
    // The refusal and the failure are logged: the claim below is not about an empty log.
    expect(text).toContain('header-not-allowed')
    expect(text).toContain('403')
    expect(text).not.toContain('hub.test')
    expect(text).not.toContain('clip-7')
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain(FILE_NAME)
  })
})

describe('the sign-in travels to the connected hub and nowhere else', () => {
  // The shell accepts any hub prepared in this run, so after a switch from one hub
  // to another the page is the only thing that knows which one the token belongs to.
  it.each([
    ['another hub this window signed in to earlier', 'https://other-hub.test:8443/files/clip-7'],
    ['a public link', 'https://files.example/clip-7.mp4'],
    ['the same host on another port', 'https://hub.test:9443/files/clip-7'],
    ['the same host over plain http', 'http://hub.test:8443/files/clip-7'],
  ])('opens %s as before, without the token and without a notice', async (_name, url) => {
    const downloadHubFile = installShell(4, async () => ({ status: 'failed', httpStatus: 401 }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current({ ...REQUEST, url })).toBe('delivered')
    expect(downloadHubFile).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith(url, '_blank')
    expect(notice).not.toHaveBeenCalled()
    expect(JSON.stringify([open.mock.calls, downloadHubFile.mock.calls, logged()])).not.toContain(TOKEN)
  })

  it('opens the address as before when no hub is connected', async () => {
    connected.serverUrl = null
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('delivered')
    expect(downloadHubFile).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(URL_ON_HUB, '_blank')
    expect(notice).not.toHaveBeenCalled()
  })

  it('follows the hub the window is connected to NOW', async () => {
    connected.serverUrl = 'https://other-hub.test:8443'
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownloadOutcome())

    await result.current(REQUEST)
    expect(downloadHubFile).not.toHaveBeenCalled()
    await result.current({ ...REQUEST, url: 'https://other-hub.test:8443/files/clip-7' })
    expect(downloadHubFile).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('everywhere else the download is what it was', () => {
  it('opens the address in a plain browser', async () => {
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('delivered')
    expect(open).toHaveBeenCalledWith(URL_ON_HUB, '_blank')
    expect(notice).not.toHaveBeenCalled()
  })

  it('opens the address in a shell older than API 4, even one that carries the method', async () => {
    const downloadHubFile = installShell(3, async () => ({ status: 'saved' }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(REQUEST)).toBe(true)
    expect(downloadHubFile).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(URL_ON_HUB, '_blank')
  })

  it('opens the address in an API 4 shell that lacks the method', async () => {
    Reflect.set(window, GLOBAL, { ...base, bridgeApi: 4 })
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current(REQUEST)).toBe(true)
    expect(open).toHaveBeenCalledWith(URL_ON_HUB, '_blank')
  })

  it('opens an address that is not an absolute web address', async () => {
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const open = spyOpen()
    const { result } = renderHook(() => useMediaDownload())

    expect(await result.current({ ...REQUEST, url: '/files/clip-7' })).toBe(true)
    expect(downloadHubFile).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith('/files/clip-7', '_blank')
  })

  it('reports a plain failure, untold, when the browser refuses to open it', async () => {
    vi.spyOn(window, 'open').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { result } = renderHook(() => useMediaDownloadOutcome())

    expect(await result.current(REQUEST)).toBe('failed')
    expect(notice).not.toHaveBeenCalled()
  })

  it('does not ask the shell on a phone', async () => {
    setTestPlatform('ios')
    const downloadHubFile = installShell(4, async () => ({ status: 'saved' }))
    const { result } = renderHook(() => useMediaDownloadOutcome())

    await result.current(REQUEST)
    expect(downloadHubFile).not.toHaveBeenCalled()
  })
})
