/** Beside a camera page, built in or from its file: draws nothing, times the page's first frame (planning#909). */
import React, { useEffect, useRef, useState } from 'react'

import { cameraPageClosed, cameraPageDrawn, cameraPageOpened, type CameraPageVersion } from './camera-page-measures.js'

export interface PageFileCost {
  readonly bytes: number
  readonly readMs: number
  readonly evalMs: number
}

export interface CameraPageMeasuredProps {
  readonly version: CameraPageVersion
  readonly deviceId: number
  /** When the page was asked for, on `performance.now()`. */
  readonly startedAt: number
  /** `null` for the built-in page. */
  readonly cost: PageFileCost | null
}

export function CameraPageMeasured(props: CameraPageMeasuredProps): null {
  // One opening per mount: a camera switched inside the page is not another opening of the page.
  const openedWith = useRef(props)
  useEffect(() => {
    const { version, deviceId, startedAt, cost } = openedWith.current
    cameraPageOpened(version, deviceId)
    const frame = requestAnimationFrame(() => cameraPageDrawn({ bytes: cost?.bytes ?? null, readMs: cost?.readMs ?? null, evalMs: cost?.evalMs ?? null, firstRenderMs: performance.now() - startedAt }))
    return () => {
      cancelAnimationFrame(frame)
      cameraPageClosed()
    }
  }, [])
  return null
}

/** The same figures for the built-in page, to compare. */
export function BuiltInCameraMeasured({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const [startedAt] = useState(() => performance.now())
  return <CameraPageMeasured version="builtIn" deviceId={deviceId} startedAt={startedAt} cost={null} />
}
