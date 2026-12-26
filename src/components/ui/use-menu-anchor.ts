/**
 * useMenuAnchor — the button half of a {@link RowsMenu}: the box of the control that opens it, and whether it is open.
 * Put `ref` on a `View` that native cannot collapse (`collapsable={false}`), call `show` on press, hand `anchor`,
 * `visible` and `onClose` to the menu.
 */
import { useCallback, useRef, useState } from 'react'
import type { ViewInstance } from 'react-native'

import type { AnchorRect } from './dropdown-placement.js'

export interface MenuAnchor {
  readonly ref: React.RefObject<ViewInstance | null>
  readonly anchor: AnchorRect | null
  readonly visible: boolean
  readonly show: () => void
  readonly onClose: () => void
}

export function useMenuAnchor(): MenuAnchor {
  const ref = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const [visible, setVisible] = useState(false)
  const show = useCallback((): void => {
    ref.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height })
      setVisible(true)
    })
  }, [])
  const onClose = useCallback((): void => setVisible(false), [])
  return { ref, anchor, visible, show, onClose }
}
