/**
 * use-mouse-drag-scroll — a mouse on a scroll view, in a browser (planning#1722): the left button drags it as a finger
 * does (`mouse-drag-scroll.ts`), and the host may take the wheel. On a phone it does nothing, nor where it is not enabled:
 * a mouse selects text there.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { Platform, type ScrollViewInstance } from 'react-native'

import { attachMouseDragScroll, type MouseDragScroll } from '../lib/mouse-drag-scroll.js'

/** What the drag and glide handlers of a list read of a scroll event: all this can say. */
export interface ScrollReport {
  readonly nativeEvent: { readonly contentOffset: { readonly y: number } }
}

type ReportHandler = ((event: ScrollReport) => void) | undefined

export interface MouseDragScrollOptions {
  readonly enabled: boolean
  readonly scrollViewRef: RefObject<ScrollViewInstance | null>
  readonly onDragBegin: ReportHandler
  readonly onDragEnd: ReportHandler
  readonly onGlideBegin: ReportHandler
  readonly onGlideEnd: ReportHandler
  /** Something else took the list during a drag or a glide: the gesture is over and seeks nowhere. */
  readonly onAbandon: ReportHandler
  readonly onPressEnd: (() => void) | undefined
  /** A turn over the list. `preventDefault` takes it; otherwise the browser scrolls the list for it. */
  readonly onWheel: ((event: WheelEvent) => void) | undefined
}

/** What the owner of the list tells the mouse. Without a mouse both do nothing. */
export type MouseDragScrollHandle = Pick<MouseDragScroll, 'listMoved' | 'abandonGlide'>

export function useMouseDragScroll(options: MouseDragScrollOptions): MouseDragScrollHandle {
  const { enabled, scrollViewRef } = options
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })
  const mouseRef = useRef<MouseDragScroll | null>(null)

  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return undefined
    const node: unknown = scrollViewRef.current?.getScrollableNode()
    if (!(node instanceof HTMLElement)) return undefined
    const report = (): ScrollReport => ({ nativeEvent: { contentOffset: { y: node.scrollTop } } })
    const mouse = attachMouseDragScroll(node, {
      onDragBegin: () => latest.current.onDragBegin?.(report()),
      onDragEnd: () => latest.current.onDragEnd?.(report()),
      onGlideBegin: () => latest.current.onGlideBegin?.(report()),
      onGlideEnd: () => latest.current.onGlideEnd?.(report()),
      onAbandon: () => latest.current.onAbandon?.(report()),
      onPressEnd: () => latest.current.onPressEnd?.(),
    })
    mouseRef.current = mouse
    const onWheel = (event: WheelEvent): void => {
      mouse.abandonGlide()
      latest.current.onWheel?.(event)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', onWheel)
      mouse.detach()
      mouseRef.current = null
    }
  }, [enabled, scrollViewRef])

  return useMemo(() => ({
    listMoved: (offset, samePlace) => mouseRef.current?.listMoved(offset, samePlace),
    abandonGlide: () => mouseRef.current?.abandonGlide(),
  }), [])
}
