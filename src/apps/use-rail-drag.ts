/**
 * use-rail-drag — drag an app entry inside the desktop rail (planning#1238). Web only; the pointer
 * logic is `rail-drag-controller.ts`, this hook gives it React state and the entries' measured slots.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, type LayoutChangeEvent } from 'react-native'

import { createRailDrag, type RailDragController, type RailDragState } from './rail-drag-controller.js'

export type { RailDragState } from './rail-drag-controller.js'

export interface RailPointerEvent {
  readonly nativeEvent: { readonly clientY?: number; readonly pointerType?: string; readonly button?: number }
}

export interface RailDrag {
  readonly drag: RailDragState | null
  readonly onLayout: (id: string, e: LayoutChangeEvent) => void
  /** The entry's DOM node registrar (one stable callback per id), read at the press for its current slot. */
  readonly onNode: (id: string) => (node: unknown) => void
  readonly onPointerDown: (id: string, e: RailPointerEvent) => void
  readonly consumedClick: () => boolean
  readonly allowsLongPress: () => boolean
}

export function useRailDrag(ids: readonly string[], onDrop: (id: string, toIndex: number) => void): RailDrag {
  const [drag, setDrag] = useState<RailDragState | null>(null)
  const idsRef = useRef(ids)
  idsRef.current = ids
  const onDropRef = useRef(onDrop)
  onDropRef.current = onDrop
  const [nodes] = useState(() => new Map<string, HTMLElement>())
  const [registrars] = useState(() => new Map<string, (node: unknown) => void>())
  const controller = useRef<RailDragController | null>(null)
  const get = useCallback((): RailDragController => {
    if (controller.current === null) {
      controller.current = createRailDrag({
        target: document,
        getIds: () => idsRef.current,
        onDrop: (id, to) => onDropRef.current(id, to),
        onChange: setDrag,
        measure: (id) => {
          const node = nodes.get(id)
          return node === undefined ? undefined : { y: node.offsetTop, height: node.offsetHeight }
        },
      })
    }
    return controller.current
  }, [])
  useEffect(() => () => controller.current?.dispose(), [])

  const onLayout = useCallback((id: string, e: LayoutChangeEvent) => {
    if (Platform.OS !== 'web') return
    const { y, height } = e.nativeEvent.layout
    get().setSlot(id, { y, height })
  }, [get])
  const onNode = useCallback((id: string) => {
    let register = registrars.get(id)
    if (register === undefined) {
      register = (node: unknown) => {
        if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) nodes.set(id, node)
        else nodes.delete(id)
      }
      registrars.set(id, register)
    }
    return register
  }, [nodes, registrars])
  const onPointerDown = useCallback((id: string, e: RailPointerEvent) => {
    if (Platform.OS === 'web') get().pointerDown(id, e.nativeEvent)
  }, [get])
  const consumedClick = useCallback(() => controller.current?.consumedClick() ?? false, [])
  const allowsLongPress = useCallback(() => controller.current?.allowsLongPress() ?? true, [])
  return useMemo(() => ({ drag, onLayout, onNode, onPointerDown, consumedClick, allowsLongPress }), [drag, onLayout, onNode, onPointerDown, consumedClick, allowsLongPress])
}
