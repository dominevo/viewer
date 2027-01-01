/**
 * native-live-picture: the native view of the live picture, where this app has it (planning#1794). iPhone only, and only
 * in a binary that carries the module: an older one answers `null` and plays as it did.
 */
import { requireOptionalNativeModule } from 'expo-modules-core'
import type { ComponentType } from 'react'
import { Platform } from 'react-native'

import type { LivePictureViewProps } from '../../modules/live-picture/src/index'

export type LivePictureComponent = ComponentType<LivePictureViewProps>

let found: LivePictureComponent | null | undefined

export function nativeLivePicture(): LivePictureComponent | null {
  if (found !== undefined) return found
  if (Platform.OS !== 'ios' || requireOptionalNativeModule('DominevoLivePicture') === null) {
    found = null
    return found
  }
  // Read only here: the module's view throws where the binary has no such view.
  const module: typeof import('../../modules/live-picture/src/index') = require('../../modules/live-picture/src/index')
  found = module.LivePictureView
  return found
}
