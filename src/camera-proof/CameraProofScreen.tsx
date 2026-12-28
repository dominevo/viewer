/**
 * CameraProofScreen — the camera page run from its bundle (planning#909, stage 4, a proof), behind the switch in
 * Settings → Diagnostics. It is drawn by the page's own route, so links, Back and the shell's bars are the same.
 * A bundle that does not load, or that crashes while drawing, gives way to the compiled page.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'

import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { log } from '../lib/logger.js'
import { useAppLoadMeasures } from '../plugins/app-load-measures.js'
import type { PluginLoad } from '../plugins/plugin-loader.js'
import { CameraDetailScreen } from '../screens/CameraDetailScreen.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { pathOfCamera, type ProofCamera } from './proof-path.js'

const PROOF_APP = 'camera-proof'

type Loader = () => Promise<PluginLoad>

/** The switch as it was when this page opened: a page on screen is never replaced. */
export function useCameraProof(): boolean {
  const [on] = useState(() => useDeviceSettingsStore.getState().settings.cameraProof)
  return on
}

// One evaluation per run of the app, as a compiled page has. Its modules are read here, so that nothing of the proof
// runs while the switch is off.
let loading: Promise<PluginLoad> | null = null
const loadOnce: Loader = () => {
  if (loading === null) {
    const { loadProof }: { readonly loadProof: Loader } = require('./load-proof.js')
    loading = loadProof()
  }
  return loading
}

export interface CameraProofScreenProps {
  readonly camera: ProofCamera
  readonly load?: Loader
}

export function CameraProofScreen({ camera, load = loadOnce }: CameraProofScreenProps): React.JSX.Element | null {
  const [loaded, setLoaded] = useState<PluginLoad | null>(null)
  const startedAt = useRef(0)
  useEffect(() => {
    let alive = true
    startedAt.current = performance.now()
    void load().then((result) => {
      if (result.status !== 'ok') log.error('plugin', 'the camera page bundle did not load; the built-in page is shown', { ...result })
      if (alive) setLoaded(result)
    })
    return () => {
      alive = false
    }
  }, [load])
  const onShown = useCallback(() => {
    if (loaded?.status !== 'ok') return
    useAppLoadMeasures.getState().record(PROOF_APP, { ...loaded.cost, build: loaded.build, version: loaded.version, from: 'cache', firstRenderMs: performance.now() - startedAt.current })
  }, [loaded])
  if (loaded === null) return null
  const compiled = <CameraDetailScreen deviceId={camera.deviceId} initialSeekMs={camera.atMs ?? undefined} seekIsCarried={camera.carried} />
  if (loaded.status !== 'ok') return compiled
  const Page = loaded.component
  return (
    <RenderErrorBoundary fallback={compiled} onError={(error) => log.error('plugin', 'the camera page bundle crashed; the built-in page is shown', { error: error.message })}>
      <Page appId={PROOF_APP} initialPath={pathOfCamera(camera)} />
      <Shown onShown={onShown} />
    </RenderErrorBoundary>
  )
}

/** Mounts in the page's own commit. */
function Shown({ onShown }: { readonly onShown: () => void }): null {
  useEffect(() => {
    const frame = requestAnimationFrame(onShown)
    return () => cancelAnimationFrame(frame)
  }, [onShown])
  return null
}
