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
import * as ReactQuery from '@tanstack/react-query'
import * as ReactNavigation from '@react-navigation/native'
import * as NativeStack from 'expo-router/native-stack'
import * as AsyncStorage from '@react-native-async-storage/async-storage'
import * as ScreenOrientation from 'expo-screen-orientation'
import * as VolumeManager from 'react-native-volume-manager'

import { createHostRequire, type HostRequire } from './host-registry.js'
import * as ViewerKit from './viewer-kit.js'
import { volumeManagerFor } from './volume-manager-stub.js'

let shared: HostRequire | null = null

/** The `require` handed to every bundle. */
export function hostRequire(): HostRequire {
  if (shared === null) {
    shared = createHostRequire({
      react: React,
      'react-native': ReactNative,
      'react-native-video': ReactNativeVideo,
      'expo-image': ExpoImage,
      'react-native-safe-area-context': SafeAreaContext,
      'expo-linear-gradient': LinearGradient,
      '@tanstack/react-query': ReactQuery,
      '@react-navigation/native': ReactNavigation,
      '@react-navigation/native-stack': NativeStack,
      '@dominevo/viewer-kit': ViewerKit,
      '@react-native-async-storage/async-storage': AsyncStorage,
      'expo-screen-orientation': ScreenOrientation,
      'react-native-volume-manager': volumeManagerFor(ReactNative.Platform.OS, VolumeManager),
    })
  }
  return shared
}
