/**
 * `KitDropZone` — wrap a list so files dragged from the desktop land on it (web and Electron).
 * It draws nothing of its own: `children` is a render function that receives `active` (a file is
 * being dragged over) and decides how to show it. On the phone it renders the children untouched and
 * never calls `onFiles`.
 */
import React, { useEffect, useReducer, useRef } from 'react'
import { Platform, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native'

import { adoptWebFiles, type KitPickedFile } from './kit-file-upload.js'
import { DROP_ZONE_IDLE, attachDropZone, isDragOver, reduceDropZone } from './kit-drop-zone-model.js'

export interface KitDropZoneProps {
  /** Dropped files, already registered: hand each `handle` to `uploadFile`. */
  readonly onFiles: (files: KitPickedFile[]) => void
  readonly disabled?: boolean
  readonly style?: StyleProp<ViewStyle>
  readonly children: (state: { active: boolean }) => React.ReactNode
}

export function KitDropZone({ onFiles, disabled = false, style, children }: KitDropZoneProps): React.JSX.Element {
  const ref = useRef<ViewInstance>(null)
  const [state, dispatch] = useReducer(reduceDropZone, DROP_ZONE_IDLE)
  const latest = useRef(onFiles)
  latest.current = onFiles

  useEffect(() => {
    // On the web a View ref IS the DOM element.
    const node: unknown = ref.current
    if (Platform.OS !== 'web' || disabled || !(node instanceof HTMLElement)) return undefined
    const detach = attachDropZone(node, {
      onAction: dispatch,
      onFiles: (files) => {
        if (files.length > 0) latest.current(adoptWebFiles(files))
      },
    })
    return () => {
      detach()
      // Detached mid-drag, no `dragleave` will ever come: do not stay lit.
      dispatch('drop')
    }
  }, [disabled])

  return (
    <View ref={ref} style={style}>
      {children({ active: !disabled && isDragOver(state) })}
    </View>
  )
}
