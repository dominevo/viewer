/**
 * camera-page-measures — what opening the camera page cost, built in and run from its file, side by side
 * (planning#909). In memory, for Settings → Diagnostics, and one shipped line per opening. The time to the live picture
 * is the `live:open` figure (`live/live-open.ts`): from the press to the picture the viewer sees.
 *
 * Only on a phone where the trial is on, or was in this run of the app.
 */
import { create } from 'zustand'

import { log } from '../lib/logger.js'
import type { LiveOpenLine } from '../live/live-open.js'
import { APP_LOAD_SCOPE } from '../plugins/app-load-measures.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'

export type CameraPageVersion = 'builtIn' | 'file'

/** `null`: not measured, or nothing to measure. The built-in page is not read or evaluated on its own. */
export interface CameraPageDraw {
  readonly bytes: number | null
  readonly readMs: number | null
  readonly evalMs: number | null
  readonly firstRenderMs: number
}
export interface CameraPageOpening extends CameraPageDraw {
  readonly liveMs: number | null
}
export interface CameraPageMeasure {
  /** The first opening of this run: the one that reads and evaluates the file. */
  readonly first: CameraPageOpening
  readonly latest: CameraPageOpening
}
export interface CameraPageMeasuresState {
  readonly pages: Readonly<Partial<Record<CameraPageVersion, CameraPageMeasure>>>
}
export type LivePicture = Pick<LiveOpenLine, 'deviceId' | 'clock' | 'view' | 'shownMs' | 'drawnMs'>

interface OpenPage {
  readonly version: CameraPageVersion
  readonly deviceId: number
  readonly draw: CameraPageDraw | null
}

export const useCameraPageMeasures = create<CameraPageMeasuresState>(() => ({ pages: {} }))

let open: OpenPage | null = null

const inUse = (): boolean => useDeviceSettingsStore.getState().settings.cameraProof || useCameraPageMeasures.getState().pages.file !== undefined
const whole = (ms: number | null): number | null => (ms === null ? null : Math.round(ms))

function finish(liveMs: number | null): void {
  const page = open
  open = null
  if (page === null || page.draw === null) return
  const { bytes, readMs, evalMs, firstRenderMs } = page.draw
  const opening: CameraPageOpening = { bytes, readMs: whole(readMs), evalMs: whole(evalMs), firstRenderMs: Math.round(firstRenderMs), liveMs: whole(liveMs) }
  log.info(APP_LOAD_SCOPE, 'camera page opened', { app: 'camera-proof', page: page.version, deviceId: page.deviceId, ...opening })
  useCameraPageMeasures.setState(({ pages }) => ({ pages: { ...pages, [page.version]: { first: pages[page.version]?.first ?? opening, latest: opening } } }))
}

export function cameraPageOpened(version: CameraPageVersion, deviceId: number): void {
  finish(null)
  open = inUse() ? { version, deviceId, draw: null } : null
}

export function cameraPageDrawn(draw: CameraPageDraw): void {
  if (open !== null) open = { ...open, draw }
}

/** Every live opening of the app passes here; only the one this page was opened for counts. */
export function cameraPageLive(line: LivePicture): void {
  if (open === null || line.deviceId !== open.deviceId || line.view !== 'live' || line.clock !== 'tap') return
  finish(line.shownMs ?? line.drawnMs)
}

/** Closed before the picture, or after it: then there is nothing left to say. */
export function cameraPageClosed(): void {
  finish(null)
}
