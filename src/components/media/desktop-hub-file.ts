/**
 * A hub file saved by the desktop window itself (bridge API 4, planning#1522).
 *
 * The bundled page has no hub session a browser could reuse, so opening the
 * address hands the system browser a link it cannot follow. A shell with bridge
 * API 4 fetches the file with the page's `Authorization` header and shows its own
 * save dialog (`downloadHubFile`).
 *
 * The viewer bundle can run inside an older shell, so the method is
 * feature-detected, and its answer crosses a process boundary, so it is narrowed
 * here and never trusted by type.
 */
import type {
  DesktopHubFileRefusal,
  DesktopHubFileRequest,
  DesktopHubFileResult,
  DesktopViewerBridge,
} from '@dominevo/types'

import { isHubOrigin } from '../../lib/hub-origin.js'

/** The first bridge API that carries `downloadHubFile`. */
export const HUB_FILE_BRIDGE_API = 4

const AUTHORIZATION = 'authorization'

const REFUSALS: Readonly<Record<DesktopHubFileRefusal, true>> = {
  'not-allowed': true,
  'invalid-request': true,
  'not-a-web-url': true,
  'origin-not-prepared': true,
  'header-not-allowed': true,
  'no-window': true,
}

/** What the viewer hands the shell: one file of the hub. */
export interface HubFileAsk {
  readonly url: string
  readonly fileName: string
  readonly headers?: Readonly<Record<string, string>>
}

/** Asks the shell for one file. The answer is still unread. */
export type DesktopHubFileSaver = (request: DesktopHubFileRequest) => Promise<unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isRefusal(value: unknown): value is DesktopHubFileRefusal {
  return typeof value === 'string' && value in REFUSALS
}

/** The shell's file saver, or null: no shell, a shell below API 4, or one without the method. */
export function desktopHubFileSaver(bridge: DesktopViewerBridge | null): DesktopHubFileSaver | null {
  if (bridge === null) return null
  const api: unknown = bridge.bridgeApi
  if (typeof api !== 'number' || api < HUB_FILE_BRIDGE_API) return null
  if (typeof bridge.downloadHubFile !== 'function') return null
  return (request) => bridge.downloadHubFile(request)
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function authorizationOf(headers: Readonly<Record<string, string>> | undefined): string | null {
  if (headers === undefined) return null
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === AUTHORIZATION && value.length > 0) return value
  }
  return null
}

/**
 * The request for the shell, or null when the file is not the shell's to fetch:
 * an address that is not an absolute web address ON THE CONNECTED HUB
 * (`hubUrl`), or no connected hub at all.
 *
 * The origin test is the page's to make. The shell accepts any hub prepared in
 * this run, so after a switch from one hub to another it would carry the new
 * hub's token to an address on the old one; only the page knows which hub the
 * token belongs to. Only `Authorization` travels: the shell refuses any other header.
 *
 * Narrower than `mayCarryHubCredential` ON PURPOSE: an address elected for the
 * hub (`connection/trusted-origins.ts`) may carry the sign-in from the page,
 * but the shell fetches only from a hub it prepared, and an elected address is
 * not one. It is opened like any other address instead.
 */
export function hubFileRequest({ url, fileName, headers }: HubFileAsk, hubUrl: string | null): DesktopHubFileRequest | null {
  if (!isWebUrl(url) || !isHubOrigin(hubUrl, url)) return null
  const authorization = authorizationOf(headers)
  return {
    url,
    ...(authorization === null ? {} : { headers: { Authorization: authorization } }),
    suggestedName: fileName,
  }
}

/** The shell's answer, narrowed. One that cannot be read is a failure with no answer from the hub. */
export function parseHubFileResult(value: unknown): DesktopHubFileResult {
  if (isRecord(value)) {
    switch (value['status']) {
      case 'saved':
        return { status: 'saved' }
      case 'cancelled':
        return { status: 'cancelled' }
      case 'refused': {
        const reason = value['reason']
        return { status: 'refused', reason: isRefusal(reason) ? reason : 'invalid-request' }
      }
      case 'failed': {
        const httpStatus = value['httpStatus']
        return { status: 'failed', httpStatus: typeof httpStatus === 'number' ? httpStatus : null }
      }
    }
  }
  return { status: 'failed', httpStatus: null }
}

/** What to tell the person. */
export interface HubFileNotice {
  readonly messageKey: string
  readonly values?: Readonly<Record<string, number>>
}

/** The notice for an answer, or null when there is nothing to say (saved, or the dialog closed). */
export function hubFileNotice(result: DesktopHubFileResult): HubFileNotice | null {
  switch (result.status) {
    case 'saved':
    case 'cancelled':
      return null
    case 'refused':
      return { messageKey: 'v2.mediaDownload.refused' }
    case 'failed':
      return result.httpStatus === null
        ? { messageKey: 'v2.mediaDownload.failedNoAnswer' }
        : { messageKey: 'v2.mediaDownload.failedStatus', values: { status: result.httpStatus } }
  }
}
