/**
 * use-rail-drag — drag an app entry inside the desktop rail (planning#1238). Web only, mouse or pen: a
 * press that moves past a small threshold lifts the entry, the pointer carries it, and a release over
 * another slot reports the drop. A touch keeps its long press (it opens "Edit apps"). A press that
 * became a drag must not also select the app, so `consumedClick` tells the entry to ignore the press.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, type LayoutChangeEvent } from 'react-native'

import { dropIndexFor, indicatorY, type RailSlot } from './rail-reorder.js'

const DRAG_THRESHOLD = 6

export interface RailDragState {
  readonly id: string
  readonly dy: number
  readonly indicator: number | null
}

export interface RailPointerEvent {
  readonly nativeEvent: { readonly clientY?: number; readonly pointerType?: string; readonly button?: number }
}

export function useRailDrag(ids: readonly string[], onDrop: (id: string, toIndex: number) => void) {
  const [drag, setDrag] = useState<RailDragState | null>(null)
  const slots = useRef(new Map<string, RailSlot>())
  const idsRef = useRef(ids)
  idsRef.current = ids
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop
  const swallow = useRef(false)
  const cleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  const onLayout = useCallback((id: string, e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout
    slots.current.set(id, { y, height })
  }, [])

  const onPointerDown = useCallback((id: string, e: RailPointerEvent) => {
    if (Platform.OS !== 'web') return
    const { clientY, pointerType, button } = e.nativeEvent
    if (clientY === undefined || pointerType === 'touch' || (button !== undefined && button !== 0)) return
    cleanup.current?.()
    const startY = clientY
    let dragging = false
    const current = (): { index: number; list: RailSlot[] } => {
      const list = idsRef.current.map((key) => slots.current.get(key) ?? { y: 0, height: 0 })
      return { index: idsRef.current.indexOf(id), list }
    }
    const move = (ev: PointerEvent): void => {
      const dy = ev.clientY - startY
      if (!dragging && Math.abs(dy) < DRAG_THRESHOLD) return
      dragging = true
      const { index, list } = current()
      setDrag({ id, dy, indicator: indicatorY(list, index, dropIndexFor(list, index, dy)) })
    }
    const finish = (ev: PointerEvent, drop: boolean): void => {
      stop()
      if (!dragging) return
      swallow.current = true
      setTimeout(() => {
        swallow.current = false
      }, 300)
      setDrag(null)
      if (!drop) return
      const { index, list } = current()
      const to = dropIndexFor(list, index, ev.clientY - startY)
      if (to !== index) onDropRef.current(id, to)
    }
    const up = (ev: PointerEvent): void => finish(ev, true)
    const cancel = (ev: PointerEvent): void => finish(ev, false)
    // The glyph is an <img>: the browser would start its own image drag and cancel the pointer.
    const noNativeDrag = (ev: Event): void => ev.preventDefault()
    const stop = (): void => {
      document.removeEventListener('dragstart', noNativeDrag)
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', cancel)
      cleanup.current = null
    }
    document.addEventListener('dragstart', noNativeDrag)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
    cleanup.current = stop
  }, [])

  const consumedClick = useCallback(() => swallow.current || drag !== null, [drag])
  return { drag, onLayout, onPointerDown, consumedClick }
}
