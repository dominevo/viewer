/**
 * The camera page as a bundle (planning#909, stage 4). Built by `scripts/camera-proof/build.mjs`; nothing in the
 * app imports this file, so its copy of the page exists in the bundle only.
 */
import React from 'react'

import type { PluginRootProps } from '../plugins/plugin-loader.js'
import { CameraDetailScreen } from '../screens/CameraDetailScreen.js'
import { cameraOfPath } from './proof-path.js'

/** The registry it was built against. */
export const hostApi = 35

export default function CameraPage({ initialPath }: PluginRootProps): React.JSX.Element | null {
  const camera = cameraOfPath(initialPath)
  if (camera === null) return null
  return <CameraDetailScreen deviceId={camera.deviceId} initialSeekMs={camera.atMs ?? undefined} seekIsCarried={camera.carried} />
}
