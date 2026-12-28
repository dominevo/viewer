/** Settings → Diagnostics: the camera page run from its file, a trial for this device only (planning#909). */
import React, { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { PROOF_BUILT } from '../../camera-proof/bundle-asset.js'
import { cameraTrial, turnCameraTrial, useCameraTrial } from '../../camera-proof/trial.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Camera } from '../../lib/icons.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'

export function CameraTrialRow({ built = PROOF_BUILT }: { readonly built?: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const on = useDeviceSettingsStore((s) => s.settings.cameraProof)
  const stopped = useCameraTrial((s) => s.stopped)
  // The crash that ended it may be the previous run's, and no camera was opened since.
  useEffect(() => {
    if (built) void cameraTrial.ready()
  }, [built])
  const hint = !built ? 'v2.settings.cameraProofMissing' : stopped ? 'v2.settings.cameraProofStopped' : 'v2.settings.cameraProofHint'
  return (
    <ToggleRow icon={Camera} label={t('v2.settings.cameraProof')} description={t(hint)} value={built && on} disabled={!built} onValueChange={turnCameraTrial} switchTestID="camera-trial" />
  )
}
