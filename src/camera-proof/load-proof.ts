/** Loads the camera page bundle through the plugin host's own loader (planning#909, stage 4). */
import { Asset } from 'expo-asset'
import * as FileSystem from 'expo-file-system/legacy'
import * as ReactNative from 'react-native'

import { log } from '../lib/logger.js'
import { hostRequire } from '../plugins/host-modules.js'
import { HOST_API } from '../plugins/host-registry.js'
import type { PluginCache } from '../plugins/plugin-cache.js'
import { loadPlugin, type PluginLoad } from '../plugins/plugin-loader.js'
import type { PluginRef } from '../plugins/plugin-ref.js'
import { proofBundleAsset } from './bundle-asset.js'
import { withShellCore } from './proof-host.js'
import { SHELL_MODULES, SHELL_PACKAGES } from './shell-core.js'

const PROOF = 'camera-proof'

/** The file travels with the app: there is nothing to keep. */
const NO_CACHE: PluginCache = {
  get: async () => null,
  set: async () => undefined,
  remove: async () => undefined,
  move: async () => undefined,
  keys: async () => [],
}

const REF: PluginRef = {
  family: PROOF, formerly: PROOF, beta: false, build: PROOF, version: PROOF, sha256: null, bytes: null, identified: true,
  cacheKey: PROOF, request: { uri: PROOF }, hostApi: HOST_API, fallback: null, unfit: null, withdrawn: false,
  signed: { addonId: PROOF, appId: PROOF, version: PROOF, hostApi: HOST_API, nativeSha256: null, webSha256: null, signature: null },
  publisher: { packageName: null, author: null },
}

/** The file's text: on a phone from the disk, in a browser and in a development run from the server that has it. */
async function readBundle(): Promise<string> {
  const asset = Asset.fromModule(proofBundleAsset)
  if (ReactNative.Platform.OS === 'web') return (await fetch(asset.uri)).text()
  const { localUri } = await asset.downloadAsync()
  if (localUri === null) throw new Error('the camera page file is not on this phone') // i18n-ok: logged diagnostic, never drawn
  return FileSystem.readAsStringAsync(localUri)
}

export function loadProof(): Promise<PluginLoad> {
  // The page takes its Back handlers with it when it closes: it is never kept hidden, as an app's frame is.
  const require = withShellCore(hostRequire(() => true), {
    modules: SHELL_MODULES,
    packages: SHELL_PACKAGES,
    onLoadError: (id, error) => log.error('plugin', `shell module ${id} could not be loaded`, { error: error instanceof Error ? error.message : String(error) }),
  })
  return loadPlugin(REF, { fetchText: readBundle, cache: NO_CACHE, require, confirm: async () => 'unknown' })
}
