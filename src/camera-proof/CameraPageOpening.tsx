/**
 * What the camera page shows before its first picture, while its file loads: the last known frame, or the shimmer, in
 * the box the picture will take (`CameraDetailScreen`: full width under the bar; the whole screen on a phone on its side).
 */
import React from 'react'
import { useWindowDimensions, View } from 'react-native'

import { StreamPoster } from '../components/camera/StreamPoster.js'
import { useScreenTopInset } from '../navigation/shell-top-inset.js'
import { useTheme } from '../theme/theme-provider.js'

export function CameraPageOpening({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const { colors } = useTheme()
  const { width, height } = useWindowDimensions()
  const top = useScreenTopInset()
  const onItsSide = width > height
  return (
    <View testID="camera-page-opening" style={{ flex: 1, backgroundColor: colors.background, paddingTop: onItsSide ? 0 : top }}>
      <View style={onItsSide ? { flex: 1 } : { width, height: (width * 9) / 16 }}>
        <StreamPoster deviceId={deviceId} />
      </View>
    </View>
  )
}
