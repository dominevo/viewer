/**
 * use-mouse-drag-scroll — a mouse on a scroll view, in a browser (planning#1722): the left button drags it as a finger
 * does (`mouse-drag-scroll.ts`), and the host may take the wheel. On a phone it does nothing.
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { Platform, type ScrollViewInstance } from 'react-native'

import { attachMouseDragScroll, type MouseDragScroll } from '../lib/mouse-drag-scroll.js'

/** What the drag and glide handlers of a list read of a scroll event: all this can say. */
export interface ScrollReport {
  readonly nativeEvent: { readonly contentOffset: { readonly y: number } }
}

type ReportHandler = ((event: ScrollReport) => void) | undefined

export interface MouseDragScrollOptions {
  readonly scrollViewRef: RefObject<ScrollViewInstance | null>
  readonly onDragBegin: ReportHandler
  readonly onDragEnd: ReportHandler
  readonly onGlideBegin: ReportHandler
  readonly onGlideEnd: ReportHandler
  /** A turn over the list. `preventDefault` takes it; otherwise the browser scrolls the list for it. */
  readonly onWheel: ((event: WheelEvent) => void) | undefined
  readonly onPressEnd: (() => void) | undefined
}

/** Returns what to call when the app itself moves the list. */
export function useMouseDragScroll(options: MouseDragScrollOptions): MouseDragScroll['listMoved'] {
  const { scrollViewRef } = options
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })
  const mouseRef = useRef<MouseDragScroll | null>(null)

  useEffect(() => {
    if (Platform.OS !== 'web') return undefined
    const node: unknown = scrollViewRef.current?.getScrollableNode()
    if (!(node instanceof HTMLElement)) return undefined
    const report = (): ScrollReport => ({ nativeEvent: { contentOffset: { y: node.scrollTop } } })
    const mouse = attachMouseDragScroll(node, {
      onDragBegin: () => latest.current.onDragBegin?.(report()),
      onDragEnd: () => latest.current.onDragEnd?.(report()),
      onGlideBegin: () => latest.current.onGlideBegin?.(report()),
      onGlideEnd: () => latest.current.onGlideEnd?.(report()),
      onPressEnd: () => latest.current.onPressEnd?.(),
    })
    mouseRef.current = mouse
    const onWheel = (event: WheelEvent): void => {
      mouse.stopGlide()
      latest.current.onWheel?.(event)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('wheel', onWheel)
      mouse.detach()
      mouseRef.current = null
    }
  }, [scrollViewRef])

  return useCallback((offset, animated) => mouseRef.current?.listMoved(offset, animated), [])
}
