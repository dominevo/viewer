/**
 * @vitest-environment jsdom
 *
 * An export collected inside the desktop window (planning#1522): the Activity
 * list raises its own "could not be delivered" notice on `false`, so a download
 * the person has ALREADY been told about, or one they cancelled themselves,
 * must not answer `false` and raise a second one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook } from '@testing-library/react'

import i18n from '../../app/i18n.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import type { DisplayItem } from '../hub-jobs-model.js'
import { useActivityCollect } from '../use-activity-collect.js'

const notice = vi.hoisted(() => vi.fn())
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => notice }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ token: 'token-abc-123' }) }))
vi.mock('../../data/use-thumb-auth.js', () => ({
  useThumbAuth: () => ({ serverUrl: 'https://hub.test:8443', bearer: null }),
}))
vi.mock('../../data/use-exports.js', () => ({
  useResolveDownloadUrl: () => async (exportId: string) => `https://hub.test:8443/exports/${exportId}`,
}))

const GLOBAL = 'dominevoDesktop'
const base = { prepareHub: () => undefined, openAuthSession: () => undefined, shellVersion: '1.0.0' }

const ITEM: DisplayItem = {
  kind: 'hub-job',
  id: 'hub:j1',
  jobId: 'j1',
  jobKind: 'export',
  titleKey: 'v2.activity.title',
  titleParams: {},
  state: 'done',
  failureMessage: null,
  progress: null,
  cancellable: false,
  createdAt: 1,
  finishedAt: 2,
  exportId: 'e1',
}

function installShell(answer: unknown): ReturnType<typeof vi.fn> {
  const downloadHubFile = vi.fn(async () => answer)
  Reflect.set(window, GLOBAL, { ...base, bridgeApi: 4, downloadHubFile })
  return downloadHubFile
}

void i18n
beforeEach(() => setTestPlatform('web'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  notice.mockReset()
  Reflect.deleteProperty(window, GLOBAL)
  setTestPlatform('ios')
})

describe('collecting an export inside the desktop window', () => {
  it('hands the shell the resolved address with the session sign-in', async () => {
    const downloadHubFile = installShell({ status: 'saved' })
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current.download(ITEM)).toBe(true)
    expect(downloadHubFile).toHaveBeenCalledWith({
      url: 'https://hub.test:8443/exports/e1',
      headers: { Authorization: 'Bearer token-abc-123' },
      suggestedName: 'export-e1.mp4',
    })
  })

  it('leaves the list nothing to add when the person was already told', async () => {
    installShell({ status: 'failed', httpStatus: 404 })
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current.download(ITEM)).toBe(true)
    expect(notice).toHaveBeenCalledTimes(1)
  })

  it('leaves the list nothing to say when the save dialog was closed', async () => {
    installShell({ status: 'cancelled' })
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current.download(ITEM)).toBe(true)
    expect(notice).not.toHaveBeenCalled()
  })

  it('still answers false for a failure nobody was told about', async () => {
    vi.spyOn(window, 'open').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { result } = renderHook(() => useActivityCollect())

    expect(await result.current.download(ITEM)).toBe(false)
    expect(notice).not.toHaveBeenCalled()
  })
})
