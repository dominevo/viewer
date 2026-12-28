/** The camera page trial of this phone: whether it may run, and what ends it (planning#909). */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'

import { log } from '../lib/logger.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { createTrialStrikes, type TrialStrikes } from './trial-strikes.js'

const STRIKES_KEY = 'dominevo.v2.camera-proof-strikes'

/** `stopped`: it closed the app twice in a row, and nobody turned it on again since. */
export const useCameraTrial = create<{ readonly stopped: boolean }>(() => ({ stopped: false }))

export const cameraTrial: TrialStrikes = createTrialStrikes({
  read: () => AsyncStorage.getItem(STRIKES_KEY),
  write: (text) => AsyncStorage.setItem(STRIKES_KEY, text),
  onStopped: () => {
    log.warn('plugin', 'the camera page trial closed the app twice in a row; it is off')
    useCameraTrial.setState({ stopped: true })
    if (useDeviceSettingsStore.getState().settings.cameraProof) useDeviceSettingsStore.getState().setCameraProof(false)
  },
})

/** The switch in Diagnostics. */
export function turnCameraTrial(on: boolean): void {
  if (on) {
    useCameraTrial.setState({ stopped: false })
    void cameraTrial.forgiven()
  }
  useDeviceSettingsStore.getState().setCameraProof(on)
}
