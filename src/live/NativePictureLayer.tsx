/**
 * NativePictureLayer: the native view of the live picture, under the player page (planning#1794). It draws and nothing
 * else: every word of it goes to `native-picture-controller.ts`, and it takes no touch.
 */
import type { System } from '@dominevo/sdk'
import type { ReactElement } from 'react'
import { useCallback, useEffect, useRef } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'

import type { LivePictureQuality, LivePictureViewRef } from '../../modules/live-picture/src/index'
import type { LivePictureComponent } from './native-live-picture.js'
import { handPictureChannel, handPictureTicket } from './native-picture-access.js'
import type { NativePictureController, NativePictureSnapshot } from './native-picture-controller.js'

export interface NativePictureLayerProps {
  readonly View: LivePictureComponent
  readonly controller: NativePictureController
  readonly seen: NativePictureSnapshot
  readonly address: string | null
  readonly muted: boolean
  readonly quality: LivePictureQuality
  readonly getSystem: () => Pick<System, 'trpcClient'> | null
  /** The transform of the picture box, where the player is given one. */
  readonly style?: StyleProp<ViewStyle>
}

export function NativePictureLayer(props: NativePictureLayerProps): ReactElement {
  const { View: Picture, controller, seen, address, muted, quality, getSystem, style } = props
  const viewRef = useRef<LivePictureViewRef | null>(null)
  /** The dials of this source so far: the first is an opening, the rest are after a loss. */
  const dials = useRef(0)
  // Another camera, or the source that comes back, is an opening again.
  useEffect(() => {
    dials.current = 0
  }, [seen.camera, seen.isOn])
  const attach = useCallback(
    (view: LivePictureViewRef | null): void => {
      viewRef.current = view
      controller.attach(view)
    },
    [controller],
  )
  const dial = (): 'open' | 'reconnect' => {
    dials.current += 1
    return dials.current === 1 ? 'open' : 'reconnect'
  }
  const refused = (word: string | null): void => {
    if (word !== null) controller.refused(word)
  }
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      <View style={StyleSheet.absoluteFill}>
        <Picture
          ref={attach}
          style={StyleSheet.absoluteFill}
          source={seen.isOn && address !== null ? { address, camera: seen.camera, intent: seen.intent } : null}
          muted={muted}
          quality={quality}
          onPictureState={(event) => controller.heardState(event.nativeEvent)}
          onPictureAspect={(event) => controller.heardAspect(event.nativeEvent)}
          onPictureQuality={(event) => controller.heardServed(event.nativeEvent)}
          onPictureSound={(event) => controller.heardSound(event.nativeEvent)}
          onPictureHeard={(event) => controller.heardHeard(event.nativeEvent)}
          onPicturePresented={(event) => controller.heardPresented(event.nativeEvent)}
          onPictureInPicture={(event) => controller.heardPip(event.nativeEvent)}
          onTicketNeeded={(event) => {
            const view = viewRef.current
            if (view !== null) void handPictureTicket(event.nativeEvent.id, dial(), getSystem(), view).then(refused)
          }}
          onChannelOfferNeeded={(event) => {
            const view = viewRef.current
            const { id, offer } = event.nativeEvent
            if (view !== null) void handPictureChannel(id, offer, dial(), getSystem(), view).then(refused)
          }}
        />
      </View>
    </Animated.View>
  )
}
