/**
 * use-camera-still — the picture of a camera's device page (planning#1422): the last one the hub has, a new one when the
 * person asks for it, and the one on screen kept in Activity.
 *
 * Only `refresh` may force a capture, because that wakes a battery camera: opening the page and saving never do.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useActivityStore } from '../../activity/activity-instance.js'
import { snapshotItemFrom } from '../../activity/activity-model.js'
import { saveSnapshot } from '../../activity/save-snapshot.js'
import { useNotice } from '../../components/ui/confirm.js'
import { buildSnapshotMediaUrl } from '../../data/snapshot-media-url.js'
import { snapshotViewport } from '../../data/snapshot-viewport.js'
import { useSnapshot, type SnapshotSource } from '../../data/use-snapshot.js'
import { useThumbAuth } from '../../data/use-thumb-auth.js'
import { bytesToBase64 } from '../../lib/bytes-to-base64.js'
import { log } from '../../lib/logger.js'
import { useAuthHeaders } from '../../plugins/kit-hub-url.js'

/** The widest picture the hub prepares. */
export const STILL_WIDTH = 960
/** A battery camera has to wake up first; after this the press is over, whatever the hub does. */
const REFRESH_DEADLINE_MS = 60_000

export interface CameraStillInput {
  readonly deviceId: number
  readonly cameraName: string
  /** On screen, and in service: no picture is asked for a camera that is switched off. */
  readonly shown: boolean
}

export interface CameraStillSource {
  readonly source: SnapshotSource
  readonly refresh: () => void
  readonly refreshing: boolean
  readonly refreshFailed: boolean
  readonly save: () => void
  readonly saving: boolean
}

type HeadersOf = (url: string) => Record<string, string> | undefined

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

async function fetchOk(url: string, headersOf: HeadersOf, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, { headers: headersOf(url), signal })
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
  return response
}

/** The bytes of the picture on screen: a file of this phone, or the address the browser is showing. */
async function pictureBase64(uri: string, headersOf: HeadersOf): Promise<string> {
  if (uri.startsWith('file:')) {
    const FileSystem = await import('expo-file-system/legacy')
    return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })
  }
  const response = await fetchOk(uri, headersOf)
  return bytesToBase64(new Uint8Array(await response.arrayBuffer()))
}

export function useCameraStill({ deviceId, cameraName, shown }: CameraStillInput): CameraStillSource {
  const { t } = useTranslation()
  const notice = useNotice()
  const queryClient = useQueryClient()
  const addActivity = useActivityStore((s) => s.add)
  const { serverUrl } = useThumbAuth()
  const headersOf = useAuthHeaders()
  const source = useSnapshot(deviceId, shown, STILL_WIDTH)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  // Two presses in one frame are one press.
  const asked = useRef(false)
  const kept = useRef(false)

  // The list this page was opened over may have scrolled the same camera away, and would hold its picture still.
  const owner = `device-page:${useId()}`
  useEffect(() => {
    if (!shown) return undefined
    snapshotViewport.report(owner, { visible: [deviceId], hidden: [] })
    return () => snapshotViewport.forget(owner)
  }, [deviceId, owner, shown])

  const refresh = useCallback((): void => {
    if (asked.current || serverUrl === null) return
    asked.current = true
    setRefreshing(true)
    setRefreshFailed(false)
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), REFRESH_DEADLINE_MS)
    const ask = async (): Promise<void> => {
      try {
        await fetchOk(buildSnapshotMediaUrl(serverUrl, deviceId, { force: true, version: String(Date.now()), width: STILL_WIDTH }), headersOf, deadline.signal)
        // The hub names the new picture; the page then shows it like any other.
        await Promise.all([queryClient.invalidateQueries({ queryKey: ['v2', 'snapshot-overview'] }), queryClient.invalidateQueries({ queryKey: ['v2', 'snapshot-links'] })])
      } catch (error) {
        log.warn('device-page', 'a new picture could not be taken', { tags: { deviceId }, error: reasonOf(error) })
        setRefreshFailed(true)
      } finally {
        clearTimeout(timer)
        asked.current = false
        setRefreshing(false)
      }
    }
    void ask()
  }, [deviceId, headersOf, queryClient, serverUrl])

  const { uri, capturedAt } = source
  const save = useCallback((): void => {
    if (uri === null || kept.current) return
    kept.current = true
    setSaving(true)
    const keep = async (): Promise<void> => {
      const say = (key: string): void => notice({ title: t('v2.activity.title'), message: t(key) })
      try {
        const now = Date.now()
        const atMs = capturedAt ?? now
        const saved = await saveSnapshot(await pictureBase64(uri, headersOf), `snapshot-${deviceId}-${atMs}`)
        if (saved === null) throw new Error('the picture could not be written')
        addActivity(snapshotItemFrom({ uid: `${deviceId}-${now.toString(36)}`, deviceId, cameraName, atMs, fileUri: saved.uri, mime: saved.mime, now }))
        say('v2.activity.snapshotSaved')
      } catch (error) {
        log.warn('device-page', 'the picture could not be saved', { tags: { deviceId }, error: reasonOf(error) })
        say('v2.devicePage.camera.saveFailed')
      } finally {
        kept.current = false
        setSaving(false)
      }
    }
    void keep()
  }, [addActivity, cameraName, capturedAt, deviceId, headersOf, notice, t, uri])

  return { source, refresh, refreshing, refreshFailed, save, saving }
}
