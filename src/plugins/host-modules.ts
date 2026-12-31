/**
 * host-modules — the REAL module objects behind the registry ids. Imported only by the plugin frame:
 * this is the one place a plugin's dependencies are named, and every one is already in the app.
 */
import * as React from 'react'
import * as ReactNative from 'react-native'
import * as ReactNativeVideo from 'react-native-video'
import * as ExpoImage from 'expo-image'
import * as SafeAreaContext from 'react-native-safe-area-context'
import * as LinearGradient from 'expo-linear-gradient'
import * as Svg from 'react-native-svg'
import * as ReactQuery from '@tanstack/react-query'
import * as ReactNavigation from '@react-navigation/native'
// The standalone stack: it must come from the same package as the plugin's NavigationContainer and the
// frame's NavigationIndependentTree. The router's own copy registers with the shell's screen instead.
import * as NativeStack from '@react-navigation/native-stack'

import { log } from '../lib/logger.js'
import { withGatedBack, type AnswersBack } from './gated-back.js'
import { createHostRequire, type HostRequire, type LazyHostModules } from './host-registry.js'
import type { FrameMediaDevice } from './frame-media-device.js'
import type { MediaDeviceApi } from '../../modules/dominevo-media-device/src/media-device.js'
import { mediaDeviceFor } from './media-device-host.js'
import * as ViewerKit from './viewer-kit.js'
import { MarkingVideo } from './marking-video.js'
import { RememberingNavigationContainer } from './remembering-navigation.js'
import { volumeManagerFor } from './volume-manager-stub.js'
import { webviewFor } from './webview-host.js'

// Native modules a binary may lack: loaded on the first require of a plugin that asks for them, so a
// missing one fails only that plugin (an import here would break every plugin, and the app's plugin host).
const LAZY: LazyHostModules = {
  '@react-native-async-storage/async-storage': () => require('@react-native-async-storage/async-storage'),
  'expo-screen-orientation': () => require('expo-screen-orientation'),
  'react-native-volume-manager': () => volumeManagerFor(ReactNative.Platform.OS, () => require('react-native-volume-manager')),
  // API 5. No web build exists: a plugin renders DOM on web and must not require it there.
  'react-native-webview': () => webviewFor(ReactNative.Platform.OS, () => require('react-native-webview')),
  // Ours (modules/dominevo-media-device): a binary built before it rejects the plugin's `import()`.
  'dominevo-media-device': () => mediaDevice(),
}

function mediaDevice(): MediaDeviceApi {
  return mediaDeviceFor(ReactNative.Platform.OS, () => require('../../modules/dominevo-media-device/src/index').default)
}

let shared: HostRequire | null = null

/**
 * The `require` handed to a bundle; `answersBack` says whether the frame it runs in is the one on screen, and `held` is
 * what that frame holds of the phone's screen and outputs.
 */
export function hostRequire(answersBack: AnswersBack, held?: FrameMediaDevice): HostRequire {
  const modules = sharedRequire()
  const reactNative = withGatedBack(ReactNative, answersBack)
  return (id) => {
    if (id === 'react-native') return reactNative
    const shared = modules(id)
    // Loaded and refused like any other first; the frame then gets its own hold on it.
    return id === 'dominevo-media-device' && held !== undefined ? held.wrap(mediaDevice()) : shared
  }
}

function sharedRequire(): HostRequire {
  if (shared === null) {
    shared = createHostRequire({
      react: React,
      'react-native': ReactNative,
      // A mounted Video marks its route non-restorable (marking-video.ts): returning never restarts playback.
      // A spread drops Metro's NON-enumerable `__esModule`: without it a bundler's interop
      // (esbuild `__toESM`) hands `import Video from` the whole object, not MarkingVideo.
      'react-native-video': { ...ReactNativeVideo, __esModule: true, default: MarkingVideo },
      'expo-image': ExpoImage,
      'react-native-safe-area-context': SafeAreaContext,
      'expo-linear-gradient': LinearGradient,
      // API 37. The viewer's own icons are drawn with it, so no binary is without it.
      'react-native-svg': Svg,
      '@tanstack/react-query': ReactQuery,
      // The plugin's NavigationContainer remembers where the operator was (plugin-nav-memory.ts).
      '@react-navigation/native': { ...ReactNavigation, __esModule: true, NavigationContainer: RememberingNavigationContainer },
      '@react-navigation/native-stack': NativeStack,
      '@dominevo/viewer-kit': ViewerKit,
    }, LAZY, (id, error) => log.error('plugin', `host module ${id} could not be loaded`, { error: error instanceof Error ? error.message : String(error) }))
  }
  return shared
}
