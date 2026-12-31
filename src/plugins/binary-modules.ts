/**
 * binary-modules — which of the modules a bundle names (`nativeModules`) the INSTALLED app cannot give it (planning#909).
 *
 * The names are the host's own ids (`HOST_MODULE_IDS`). One this app does not know comes with a newer version of it. Some
 * of those it knows have native code that an older binary may lack while its JS is new: only the binary can tell.
 * Asked while the list of apps is read, so nothing here loads the host modules themselves (`host-modules.ts`).
 */
import { NativeModules, Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'

import { HOST_MODULE_IDS } from './host-registry.js'

const IN_BINARY: Readonly<Record<string, () => boolean>> = {
  'expo-screen-orientation': () => requireOptionalNativeModule('ExpoScreenOrientation') !== null,
  'react-native-volume-manager': () => Boolean(NativeModules.VolumeManager),
  'dominevo-media-device': () => requireOptionalNativeModule('DominevoMediaDevice') !== null,
}

const KNOWN: ReadonlySet<string> = new Set(HOST_MODULE_IDS)

/** A browser has no binary: there the bundle's own web file is what decides. */
export function missingModules(names: readonly string[]): readonly string[] {
  if (Platform.OS === 'web') return []
  return names.filter((name) => !KNOWN.has(name) || IN_BINARY[name]?.() === false)
}
