/**
 * web-view-page: what a web view with a player page may do (planning#1368). It stays on the page it was given, and it
 * hands that page the microphone only where a person can talk through it.
 */
import { useCameras, FEATURE } from '../data/use-cameras.js'
import { isSamePage } from '../lib/same-page.js'
import { log } from '../lib/logger.js'
import { useOffersMedia } from './use-view-opening.js'

/**
 * `onShouldStartLoadWithRequest` for a view given `page`. A refusal is logged without the address, which may hold what
 * is not to be written down. `deviceId` is `null` for a page that shows no camera.
 */
function stayOnPage(page: string, deviceId: number | null): (request: { readonly url: string }) => boolean {
  return ({ url }) => {
    if (isSamePage(url, page)) return true
    log.warn('live', 'a player page was not let leave its address', deviceId === null ? {} : { tags: { deviceId } })
    return false
  }
}

export interface PageConfinement {
  readonly onShouldStartLoadWithRequest?: (request: { readonly url: string }) => boolean
}

/** Only with the hub's protocol chosen, whose page may have the microphone. Otherwise the web view is left as it comes. */
export function useStayOnPage(page: string | null, deviceId: number | null): PageConfinement {
  const offersMedia = useOffersMedia()
  return offersMedia && page !== null ? { onShouldStartLoadWithRequest: stayOnPage(page, deviceId) } : {}
}

export interface MediaCaptureGrant {
  readonly mediaCapturePermissionGrantType?: 'grant'
}

/**
 * The page is granted the microphone without asking the person again (the system asks them once) only with the hub's
 * protocol chosen and a camera that takes talk. Otherwise the web view is left as it comes.
 */
export function useMediaCaptureGrant(deviceId: number | null): MediaCaptureGrant {
  const offersMedia = useOffersMedia()
  const { data: cameras } = useCameras({ includeHidden: true })
  const takesTalk = cameras?.find((camera) => camera.id === deviceId)?.features.includes(FEATURE.twoWayAudio) ?? false
  return offersMedia && takesTalk ? { mediaCapturePermissionGrantType: 'grant' } : {}
}
