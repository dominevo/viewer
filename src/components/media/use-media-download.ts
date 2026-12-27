/**
 * use-media-download — "get this file off the hub and into the operator's
 * hands", once.
 *
 * The recipe (fetch to the cache dir + `Sharing.shareAsync` on native, open the
 * URL on web) lives here once, so the snapshot, export and activity paths cannot drift
 * on the headers they send or the mime they claim.
 *
 * Returns whether the file was DELIVERED, so the caller can say so: a download
 * that silently did nothing is the failure mode this replaces.
 *
 * ## Inside the desktop window (planning#1522)
 *
 * The bundled page has no hub session a browser could reuse, so opening the URL
 * there hands the system browser a link it cannot follow. A shell with bridge
 * API 4 saves the file itself (`desktop-hub-file.ts`): it gets the absolute URL,
 * the `Authorization` header alone and the file name. Its four answers are told
 * apart: saved, the save dialog closed (silent), and refused / failed, which
 * this hook tells the person itself, because only it knows why. An older shell
 * and a plain browser keep opening the URL.
 *
 * Only an address on the CONNECTED hub's origin goes to the shell. Any other
 * address (another hub, a public link, another port) is opened as before, with
 * no header: the token belongs to one hub and must not travel to another.
 *
 * The phone asks `mayCarryHubCredential` (`connection/trusted-origins.ts`), the
 * rule `useAuthHeaders` asks: the connected hub, or an address elected for it.
 * Any other address is still downloaded, with every header the caller passed
 * except `Authorization`. The desktop window is narrower on purpose: the shell
 * holds a sign-in for the connected hub only, so an elected address is opened
 * like a foreign one there.
 *
 * Nothing that names the file (URL, token, file name) is logged on that path.
 */
import { useCallback } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { findDesktopBridge } from '../../auth/desktop-signin.js'
import { useThumbAuth } from '../../data/use-thumb-auth.js'
import { headersForOrigin } from '../../connection/trusted-origins.js'
import { log } from '../../lib/logger.js'
import { whileWorking } from '../../lib/running-work.js'
import { useNotice } from '../ui/confirm.js'
import {
  desktopHubFileSaver,
  hubFileNotice,
  hubFileRequest,
  parseHubFileResult,
  type DesktopHubFileSaver,
} from './desktop-hub-file.js'
import type { DesktopHubFileRequest, DesktopHubFileResult } from '@dominevo/types'

/** One file to hand over. */
export interface MediaDownloadRequest {
  /** Absolute URL on the hub's data plane. */
  readonly url: string
  /** Cache file name, extension included (`export-e1.mp4`). */
  readonly fileName: string
  /** Mime for the share sheet. */
  readonly mime: string
  /** Auth headers the plane requires, if any. */
  readonly headers?: Record<string, string>
}

/**
 * Deliver one file. `false` means the operator got nothing. A save dialog the
 * operator closed answers `true`: nothing went wrong and nothing is left to say.
 */
export type MediaDownloader = (request: MediaDownloadRequest) => Promise<boolean>

/**
 * How one download ended.
 * - `delivered`: the file reached the operator.
 * - `cancelled`: the operator closed the save dialog. Say nothing.
 * - `failed`: nothing was delivered and nobody has been told: the caller says so.
 * - `failed-told`: nothing was delivered and the operator has already been told why.
 */
export type MediaDownloadOutcome = 'delivered' | 'cancelled' | 'failed' | 'failed-told'

/** Deliver one file and say how it ended. */
export type MediaDownloadRun = (request: MediaDownloadRequest) => Promise<MediaDownloadOutcome>

function shellSaver(): DesktopHubFileSaver | null {
  return desktopHubFileSaver(findDesktopBridge(typeof window === 'undefined' ? undefined : window))
}

/** Ask the shell and read its answer. A call that rejects is a failure with no answer from the hub. */
async function saveThroughShell(save: DesktopHubFileSaver, request: DesktopHubFileRequest): Promise<DesktopHubFileResult> {
  try {
    return parseHubFileResult(await save(request))
  } catch (e) {
    // The message of a transport error may quote the address: only its kind is logged.
    log.warn('media-download', 'desktop download call rejected', { kind: e instanceof Error ? e.name : typeof e })
    return { status: 'failed', httpStatus: null }
  }
}

function openInBrowser(url: string): MediaDownloadOutcome {
  try {
    window.open(url, '_blank')
    return 'delivered'
  } catch (e) {
    log.warn('media-download', 'web download open failed', {
      error: e instanceof Error ? e.message : String(e),
    })
    return 'failed'
  }
}

async function downloadOnDevice(
  { url, fileName, mime, headers }: MediaDownloadRequest,
  hubUrl: string | null,
): Promise<MediaDownloadOutcome> {
  try {
    const target = `${FileSystem.cacheDirectory}${fileName}`
    const { uri, status } = await FileSystem.downloadAsync(url, target, {
      // The sign-in rides only the connected hub or an address elected for it; any other is fetched without it.
      headers: headersForOrigin(hubUrl, url, headers),
      // FOREGROUND: the default background session aborts the app on iOS 27.
      sessionType: FileSystem.FileSystemSessionType.FOREGROUND,
    })
    // The download resolves on any answer and writes its body: an error page is not the file.
    if (status < 200 || status >= 300) {
      log.warn('media-download', 'download refused', { httpStatus: status })
      await FileSystem.deleteAsync(uri, { idempotent: true })
      return 'failed'
    }
    // No share sheet on this platform is not a failure — the bytes are on the
    // device either way, and reporting it as one would send the operator back
    // to repeat a download that worked.
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: mime })
    return 'delivered'
  } catch (e) {
    log.warn('media-download', 'download failed', {
      error: e instanceof Error ? e.message : String(e),
    })
    return 'failed'
  }
}

/** For a caller that raises its own failure notice: `failed-told` must not raise a second one. */
export function useMediaDownloadOutcome(): MediaDownloadRun {
  const notice = useNotice()
  const { t } = useTranslation()
  // The hub this window is connected to: the only origin the sign-in may travel to.
  const { serverUrl: hubUrl } = useThumbAuth()
  return useCallback(
    async (request: MediaDownloadRequest): Promise<MediaDownloadOutcome> => {
      if (Platform.OS !== 'web') return whileWorking('download', () => downloadOnDevice(request, hubUrl))
      const save = shellSaver()
      const ask = save === null ? null : hubFileRequest(request, hubUrl)
      if (save === null || ask === null) return openInBrowser(request.url)

      const result = await saveThroughShell(save, ask)
      if (result.status === 'saved') return 'delivered'
      if (result.status === 'cancelled') return 'cancelled'
      log.warn('media-download', 'desktop download not saved', {
        status: result.status,
        ...(result.status === 'refused' ? { reason: result.reason } : { httpStatus: result.httpStatus }),
      })
      const told = hubFileNotice(result)
      if (told === null) return 'failed'
      notice({ title: t('v2.mediaDownload.title'), message: t(told.messageKey, told.values ?? {}) })
      return 'failed-told'
    },
    [hubUrl, notice, t],
  )
}

export function useMediaDownload(): MediaDownloader {
  const run = useMediaDownloadOutcome()
  return useCallback(
    async (request: MediaDownloadRequest): Promise<boolean> => {
      const outcome = await run(request)
      return outcome === 'delivered' || outcome === 'cancelled'
    },
    [run],
  )
}
