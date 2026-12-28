/**
 * CameraProofScreen — the camera page run from its bundle (planning#909, stage 4, a proof), behind the switch in
 * Settings → Diagnostics. It is drawn by the page's own route, so links, Back and the shell's bars are the same.
 * A bundle that does not load, or that crashes while drawing, gives way to the compiled page; one that closes the app
 * twice in a row turns the switch off (`trial-strikes.ts`).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { log } from '../lib/logger.js'
import type { PluginLoad } from '../plugins/plugin-loader.js'
import { CameraDetailScreen } from '../screens/CameraDetailScreen.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { PROOF_BUILT } from './bundle-asset.js'
import { CameraPageMeasured, type PageFileCost } from './CameraPageMeasured.js'
import { CameraPageOpening } from './CameraPageOpening.js'
import { pathOfCamera, type ProofCamera } from './proof-path.js'
import { cameraTrial } from './trial.js'
import type { TrialStrikes } from './trial-strikes.js'

const PROOF_APP = 'camera-proof'

type Loader = () => Promise<PluginLoad>

/** The switch as it was when this page opened: a page on screen is never replaced. */
export function useCameraProof(): boolean {
  const [on] = useState(() => PROOF_BUILT && useDeviceSettingsStore.getState().settings.cameraProof)
  return on
}

// One evaluation per run of the app, as a compiled page has. Its modules are read here, so that nothing of the proof
// runs while the switch is off.
let loading: Promise<PluginLoad> | null = null
const loadOnce: Loader = async () => {
  if (loading !== null) {
    const kept = await loading
    // Read and evaluated before: this opening did not pay for it.
    return kept.status === 'ok' ? { ...kept, cost: { ...kept.cost, readMs: 0, evalMs: 0 } } : kept
  }
  const { loadProof }: { readonly loadProof: Loader } = require('./load-proof.js')
  loading = loadProof()
  return loading
}

/** What this opening shows: the page of the file with what it cost, or the built-in one. */
type Shown = { readonly file: Extract<PluginLoad, { status: 'ok' }>; readonly cost: PageFileCost } | 'builtIn'

export interface CameraProofScreenProps {
  readonly camera: ProofCamera
  readonly load?: Loader
  readonly trial?: TrialStrikes
}

export function CameraProofScreen({ camera, load = loadOnce, trial = cameraTrial }: CameraProofScreenProps): React.JSX.Element {
  const [shown, setShown] = useState<Shown | null>(null)
  const [startedAt] = useState(() => performance.now())
  /** The file's page is, or is about to be, on screen: what happens now is its doing. */
  const onScreen = useRef(false)

  useEffect(() => {
    let alive = true
    const open = async (): Promise<Shown> => {
      if ((await trial.ready()) === 'stopped') return 'builtIn'
      if (!alive) return 'builtIn'
      onScreen.current = true
      await trial.opened()
      const result = await load()
      if (result.status === 'ok') return { file: result, cost: result.cost }
      log.error('plugin', 'the camera page bundle did not load; the built-in page is shown', { ...result })
      onScreen.current = false
      await trial.closed()
      return 'builtIn'
    }
    void open()
      .catch((e: unknown): Shown => {
        log.error('plugin', 'the camera page trial could not start; the built-in page is shown', { error: e instanceof Error ? e.message : String(e) })
        return 'builtIn'
      })
      .then((next) => {
        if (alive) setShown(next)
      })
    const sub = AppState.addEventListener('change', (state) => {
      if (!onScreen.current) return
      if (state === 'background') void trial.paused()
      else if (state === 'active') void trial.opened()
    })
    return () => {
      alive = false
      sub.remove()
      if (onScreen.current) void trial.closed()
      onScreen.current = false
    }
  }, [load, trial])

  const onCrash = useCallback(
    (error: Error) => {
      log.error('plugin', 'the camera page bundle crashed; the built-in page is shown', { error: error.message })
      onScreen.current = false
      void trial.crashed()
    },
    [trial],
  )

  if (shown === null) return <CameraPageOpening deviceId={camera.deviceId} />
  const compiled = <CameraDetailScreen deviceId={camera.deviceId} initialSeekMs={camera.atMs ?? undefined} seekIsCarried={camera.carried} />
  if (shown === 'builtIn') return compiled
  const Page = shown.file.component
  return (
    <RenderErrorBoundary fallback={compiled} onError={onCrash}>
      <Page appId={PROOF_APP} initialPath={pathOfCamera(camera)} />
      <CameraPageMeasured version="file" deviceId={camera.deviceId} startedAt={startedAt} cost={shown.cost} />
    </RenderErrorBoundary>
  )
}
