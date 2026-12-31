/**
 * KitPhotoCapture — the screen of the camera, for a photo an app asked for (planning#1665). The native app may have no
 * camera module: it is then never opened (`kit-photo-pickers.ts`), and one that is opened all the same ends as `failed`.
 *
 * The photo is asked for without what the phone would write about it, and the copy the system leaves is deleted at once.
 */
import type { CameraView } from 'expo-camera'
import * as FileSystem from 'expo-file-system/legacy'
import React, { useEffect, useRef, useState } from 'react'
// ui-check-ok: the camera needs the whole screen; a sheet would cut the picture
import { StyleSheet, View } from 'react-native'
import { useWindowInsets } from '../navigation/shell-top-inset.js'
import { useTranslation } from 'react-i18next'

import { DialogWindow } from '../components/ui/DialogHost.js'
import { GlassButton } from '../components/ui/GlassButton.js'
import { MODAL_ORIENTATIONS } from '../components/ui/modal-orientations.js'
import { Camera, RefreshCw, X } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { base64ToBytes } from './kit-photo-bytes.js'
import type { CaptureResult } from './kit-photo-desk.js'
import { loadCamera } from './kit-photo-pickers.js'
import { AppModal } from '../components/ui/AppModal.js'

const SHUTTER_SIZE = 72
const QUALITY = 0.9

export interface KitPhotoCaptureProps {
  readonly onDone: (result: CaptureResult) => void
}

export function KitPhotoCapture({ onDone }: KitPhotoCaptureProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useWindowInsets()
  const [camera] = useState(loadCamera)
  const [allowed, setAllowed] = useState(false)
  const [ready, setReady] = useState(false)
  const [taking, setTaking] = useState(false)
  const [facing, setFacing] = useState<'back' | 'front'>('back')
  const view = useRef<CameraView | null>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  useEffect(() => {
    if (camera === null) {
      done.current({ state: 'failed' })
      return undefined
    }
    let here = true
    camera.Camera.requestCameraPermissionsAsync().then(
      ({ granted }) => {
        if (!here) return
        if (granted) setAllowed(true)
        else done.current({ state: 'permission-denied' })
      },
      () => {
        if (here) done.current({ state: 'failed' })
      },
    )
    return () => {
      here = false
    }
  }, [camera])

  const take = async (): Promise<void> => {
    if (view.current === null || taking) return
    setTaking(true)
    try {
      const { uri, base64 } = await view.current.takePictureAsync({ quality: QUALITY, exif: false, base64: true })
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)
      const photo = base64 === undefined ? null : base64ToBytes(base64.replace(/\s/g, ''))
      done.current(photo === null ? { state: 'failed' } : { state: 'taken', photo })
    } catch {
      done.current({ state: 'failed' })
    }
  }

  // The system asks its own question first, over the app and not over an empty screen.
  if (camera === null || !allowed) return null
  const close = (): void => onDone({ state: 'closed' })
  return (
    <AppModal name="kit-photo" visible animationType="slide" supportedOrientations={MODAL_ORIENTATIONS} onRequestClose={close}>
      <DialogWindow>
        <View testID="kit-photo-capture" style={[styles.fill, { backgroundColor: colors.background }]}>
          <camera.CameraView ref={view} style={StyleSheet.absoluteFill} facing={facing} mode="picture" onCameraReady={() => setReady(true)} onMountError={() => onDone({ state: 'failed' })} />
          <View style={[styles.top, { top: insets.top + SPACING.md, left: insets.left + SPACING.lg }]}>
            <GlassButton icon={X} label={t('v2.kitPhoto.close')} onPress={close} dense testID="kit-photo-close" />
          </View>
          <View style={[styles.bottom, { bottom: insets.bottom + SPACING.xl }]} pointerEvents="box-none">
            <GlassButton icon={Camera} label={t('v2.kitPhoto.take')} size={SHUTTER_SIZE} disabled={!ready || taking} onPress={() => void take()} dense testID="kit-photo-take" />
          </View>
          <View style={[styles.side, { bottom: insets.bottom + SPACING.xl + (SHUTTER_SIZE - SPACING.xl * 2) / 2, right: insets.right + SPACING.xl }]}>
            <GlassButton
              icon={RefreshCw}
              label={t('v2.kitPhoto.flip')}
              disabled={taking}
              onPress={() => setFacing((now) => (now === 'back' ? 'front' : 'back'))}
              dense
              testID="kit-photo-flip"
            />
          </View>
        </View>
      </DialogWindow>
    </AppModal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: 'absolute' },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  side: { position: 'absolute' },
})
